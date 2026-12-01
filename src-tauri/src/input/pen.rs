//! Pen / drawing tablet input (Phase 8).
//!
//! Backend: Windows Raw Input on HID usage page 0x0D (Digitizer), registered
//! with RIDEV_INPUTSINK so the pen is seen while you draw in any app (Krita,
//! Photoshop, Clip Studio…). Reports are decoded with the HID parser in
//! hid.dll (`HidP_*`), so any Windows Ink-compliant pen/tablet that exposes a
//! standard digitizer collection works without vendor code. See
//! HANDSTAGE_DECISIONS D-010 / D-018.
//!
//! Split in two:
//! * `PenTracker` (platform-independent, unit-tested): merges samples, emits
//!   discrete changes (proximity, contact, buttons) at once and continuous
//!   motion (position, pressure, tilt) throttled to the overlay rate; leaves
//!   proximity when a device goes quiet.
//! * `raw` (Windows): the Raw Input window + HID decoding → `PenSample`s.
//!
//! Privacy: pen data is not text. Position is a local, live value (like the
//! mouse cursor); in privacy mode the position is not sent at all.

/// One decoded pen state. `buttons`: bit 0 barrel, bit 1 eraser, bit 2+n tablet button n+1.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct PenSample {
    /// In proximity (hovering or touching).
    pub near: bool,
    /// Tip (or eraser) touching the surface.
    pub contact: bool,
    /// 0..1
    pub pressure: f32,
    /// 0..1 across the tablet surface.
    pub x: f32,
    pub y: f32,
    /// Degrees, -90..90.
    pub tilt_x: f32,
    pub tilt_y: f32,
    pub buttons: u16,
}

pub const BTN_BARREL: u16 = 1;
pub const BTN_ERASER: u16 = 2;

pub fn button_names(bits: u16) -> Vec<String> {
    let mut out = vec![];
    if bits & BTN_BARREL != 0 {
        out.push("barrel".to_string());
    }
    if bits & BTN_ERASER != 0 {
        out.push("eraser".to_string());
    }
    for i in 2..16 {
        if bits & (1 << i) != 0 {
            out.push(format!("tablet{}", i - 1));
        }
    }
    out
}

impl PenSample {
    /// Out of proximity: keeps the last position, drops everything else.
    pub fn left(&self) -> PenSample {
        PenSample { x: self.x, y: self.y, ..PenSample::default() }
    }
}

/// Quiet time after which a pen still marked "near" is treated as gone (some
/// devices stop reporting instead of sending a final out-of-range report).
pub const LEAVE_AFTER_MS: u64 = 1000;

#[derive(Default)]
pub struct PenTracker {
    /// What was last emitted.
    sent: Option<PenSample>,
    /// Latest sample, possibly not emitted yet (throttled motion).
    latest: Option<PenSample>,
    last_emit: u64,
    last_report: u64,
    /// Force the next sample out even if it equals what was sent (after an overlay reset).
    resync: bool,
}

impl PenTracker {
    /// Name of the change from `a` to `b` (for logs/debugging; the overlay uses the full state).
    fn kind(a: Option<&PenSample>, b: &PenSample) -> Option<&'static str> {
        let a = a.copied().unwrap_or_default();
        if a.near != b.near {
            return Some(if b.near { "enter" } else { "leave" });
        }
        if a.contact != b.contact {
            return Some(if b.contact { "down" } else { "up" });
        }
        if a.buttons != b.buttons {
            return Some("button");
        }
        None
    }

    /// A new report. Returns the state to broadcast now, if any.
    pub fn feed(&mut self, s: PenSample, now: u64, period_ms: u64) -> Option<(PenSample, &'static str)> {
        self.last_report = now;
        self.latest = Some(s);
        if let Some(k) = Self::kind(self.sent.as_ref(), &s) {
            return self.emit(s, k, now);
        }
        if self.sent == Some(s) && !self.resync {
            return None;
        }
        if self.resync || now.saturating_sub(self.last_emit) >= period_ms {
            return self.emit(s, "move", now);
        }
        None
    }

    /// Timers: flush throttled motion, and leave proximity when the device went quiet.
    pub fn tick(&mut self, now: u64, period_ms: u64) -> Option<(PenSample, &'static str)> {
        let latest = self.latest?;
        if latest.near && now.saturating_sub(self.last_report) >= LEAVE_AFTER_MS {
            let l = latest.left();
            self.latest = Some(l);
            return self.emit(l, "leave", now);
        }
        if self.sent != Some(latest) && now.saturating_sub(self.last_emit) >= period_ms {
            return self.emit(latest, "move", now);
        }
        None
    }

    /// How long the processor may sleep before `tick` has work (None = nothing pending).
    pub fn wait_ms(&self, now: u64, period_ms: u64) -> Option<u64> {
        let latest = self.latest?;
        let mut w: Option<u64> = None;
        if self.sent != Some(latest) {
            w = Some((self.last_emit + period_ms).saturating_sub(now));
        }
        if latest.near {
            let l = (self.last_report + LEAVE_AFTER_MS).saturating_sub(now);
            w = Some(w.map_or(l, |x| x.min(l)));
        }
        w
    }

    /// The overlay was reset: send the current state again with the next sample/tick.
    pub fn request_resync(&mut self) {
        self.resync = true;
        self.sent = None;
    }

    pub fn near(&self) -> bool {
        self.latest.map_or(false, |s| s.near)
    }

    fn emit(&mut self, s: PenSample, kind: &'static str, now: u64) -> Option<(PenSample, &'static str)> {
        self.sent = Some(s);
        self.last_emit = now;
        self.resync = false;
        Some((s, kind))
    }
}

/// Overlay message for a pen state. `with_pos = false` (privacy mode) leaves the position out.
pub fn message(s: &PenSample, kind: &str, with_pos: bool) -> String {
    let r = |v: f32| (v as f64 * 10000.0).round() / 10000.0;
    let mut st = serde_json::json!({
        "r": s.near as u8, "c": s.contact as u8, "p": r(s.pressure),
        "tx": r(s.tilt_x), "ty": r(s.tilt_y), "b": button_names(s.buttons),
    });
    if with_pos {
        st["x"] = r(s.x).into();
        st["y"] = r(s.y).into();
    }
    serde_json::json!({ "t": "x", "dev": "pen", "ev": kind, "s": st }).to_string()
}

// ------------------------------------------------------------------ HID value scaling

/// Range information of one HID value (from its value caps).
#[derive(Debug, Clone, Copy, Default)]
pub struct ValueRange {
    pub present: bool,
    pub bits: u16,
    pub log_min: i32,
    pub log_max: i32,
    pub phys_min: i32,
    pub phys_max: i32,
    /// HID unit exponent nibble (0..7 = 0..7, 8..15 = -8..-1).
    pub exp: u32,
}

impl ValueRange {
    /// Raw report bits → signed logical value (sign-extended when the logical range is signed).
    pub fn logical(&self, raw: u32) -> i32 {
        if self.log_min < 0 && self.bits > 0 && self.bits < 32 {
            let shift = 32 - self.bits as u32;
            ((raw << shift) as i32) >> shift
        } else {
            raw as i32
        }
    }

    /// 0..1 across the logical range.
    pub fn unit(&self, raw: u32) -> f32 {
        let span = (self.log_max - self.log_min) as f32;
        if span <= 0.0 {
            return 0.0;
        }
        ((self.logical(raw) - self.log_min) as f32 / span).clamp(0.0, 1.0)
    }

    /// Tilt in degrees. Uses the physical range and unit exponent when the
    /// device declares them sensibly, otherwise maps the logical extent to ±90°.
    pub fn degrees(&self, raw: u32) -> f32 {
        let v = self.logical(raw) as f32;
        let lspan = (self.log_max - self.log_min) as f32;
        let pspan = (self.phys_max - self.phys_min) as f32;
        if lspan > 0.0 && pspan > 0.0 {
            let e = if self.exp >= 8 { self.exp as i32 - 16 } else { self.exp as i32 };
            let phys = self.phys_min as f32 + (v - self.log_min as f32) * pspan / lspan;
            let deg = phys * 10f32.powi(e);
            if deg.abs() <= 90.5 {
                return deg.clamp(-90.0, 90.0);
            }
        }
        let ext = self.log_min.unsigned_abs().max(self.log_max.unsigned_abs()) as f32;
        if ext <= 0.0 {
            return 0.0;
        }
        (v / ext * 90.0).clamp(-90.0, 90.0)
    }
}

// ------------------------------------------------------------------ Windows backend

#[cfg(windows)]
#[allow(unsafe_op_in_unsafe_fn)] // thin FFI wrappers: every call here is a Win32/HID call
pub mod raw {
    use super::{PenSample, ValueRange, BTN_BARREL, BTN_ERASER};
    use crate::input::hook::RawEvent;
    use std::cell::RefCell;
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::mpsc::Sender;
    use std::sync::{Arc, OnceLock};

    use parking_lot::RwLock;
    use windows_sys::Win32::Devices::HumanInterfaceDevice::*;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Threading::GetCurrentThreadId;
    use windows_sys::Win32::UI::Input::*;
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    // Digitizer page usages
    const PAGE_DIGI: u16 = 0x0D;
    const PAGE_DESKTOP: u16 = 0x01;
    const PAGE_BUTTON: u16 = 0x09;
    const U_IN_RANGE: u16 = 0x32;
    const U_TIP: u16 = 0x42;
    const U_BARREL: u16 = 0x44;
    const U_ERASER: u16 = 0x45;
    const U_INVERT: u16 = 0x3C;
    const U_SECONDARY_BARREL: u16 = 0x5A;
    const U_PRESSURE: u16 = 0x30;
    const U_TILT_X: u16 = 0x3D;
    const U_TILT_Y: u16 = 0x3E;

    static SENDER: OnceLock<Sender<RawEvent>> = OnceLock::new();
    static DEVICES: OnceLock<Arc<RwLock<Vec<String>>>> = OnceLock::new();
    pub static THREAD_ID: AtomicU32 = AtomicU32::new(0);

    struct Device {
        /// Opaque preparsed data (u64 storage keeps it 8-byte aligned).
        pp: Vec<u64>,
        has_in_range: bool,
        x: ValueRange,
        y: ValueRange,
        pressure: ValueRange,
        tilt_x: ValueRange,
        tilt_y: ValueRange,
    }

    thread_local! {
        static CACHE: RefCell<HashMap<isize, Option<Device>>> = RefCell::new(HashMap::new());
        static CURRENT: RefCell<PenSample> = RefCell::new(PenSample::default());
    }

    fn pp_ptr(d: &Device) -> PHIDP_PREPARSED_DATA {
        d.pp.as_ptr() as PHIDP_PREPARSED_DATA
    }

    unsafe fn value_range(pp: PHIDP_PREPARSED_DATA, page: u16, usage: u16) -> ValueRange {
        let mut caps: HIDP_VALUE_CAPS = std::mem::zeroed();
        let mut n: u16 = 1;
        let st = HidP_GetSpecificValueCaps(HidP_Input, page, 0, usage, &mut caps, &mut n, pp);
        if st != HIDP_STATUS_SUCCESS || n == 0 {
            return ValueRange::default();
        }
        ValueRange {
            present: true,
            bits: caps.BitSize,
            log_min: caps.LogicalMin,
            log_max: caps.LogicalMax,
            phys_min: caps.PhysicalMin,
            phys_max: caps.PhysicalMax,
            exp: caps.UnitsExp & 0xF,
        }
    }

    unsafe fn device_name(h: isize) -> String {
        let mut len: u32 = 0;
        GetRawInputDeviceInfoW(h as _, RIDI_DEVICENAME, std::ptr::null_mut(), &mut len);
        if len == 0 {
            return String::new();
        }
        let mut buf = vec![0u16; len as usize + 1];
        GetRawInputDeviceInfoW(h as _, RIDI_DEVICENAME, buf.as_mut_ptr() as _, &mut len);
        String::from_utf16_lossy(&buf).trim_end_matches('\0').to_string()
    }

    unsafe fn open_device(h: isize) -> Option<Device> {
        let mut size: u32 = 0;
        GetRawInputDeviceInfoW(h as _, RIDI_PREPARSEDDATA, std::ptr::null_mut(), &mut size);
        if size == 0 {
            return None;
        }
        let mut pp = vec![0u64; (size as usize + 7) / 8];
        if GetRawInputDeviceInfoW(h as _, RIDI_PREPARSEDDATA, pp.as_mut_ptr() as _, &mut size) == u32::MAX {
            return None;
        }
        let p = pp.as_ptr() as PHIDP_PREPARSED_DATA;
        let mut bcaps: HIDP_BUTTON_CAPS = std::mem::zeroed();
        let mut n: u16 = 1;
        let has_in_range = HidP_GetSpecificButtonCaps(HidP_Input, PAGE_DIGI, 0, U_IN_RANGE, &mut bcaps, &mut n, p) == HIDP_STATUS_SUCCESS && n > 0;
        let d = Device {
            has_in_range,
            x: value_range(p, PAGE_DESKTOP, 0x30),
            y: value_range(p, PAGE_DESKTOP, 0x31),
            pressure: value_range(p, PAGE_DIGI, U_PRESSURE),
            tilt_x: value_range(p, PAGE_DIGI, U_TILT_X),
            tilt_y: value_range(p, PAGE_DIGI, U_TILT_Y),
            pp,
        };
        let name = device_name(h);
        if let Some(list) = DEVICES.get() {
            let mut l = list.write();
            if !l.contains(&name) {
                l.push(name);
            }
        }
        Some(d)
    }

    unsafe fn value(d: &Device, page: u16, usage: u16, r: &ValueRange, report: &[u8]) -> Option<u32> {
        if !r.present {
            return None;
        }
        let mut v: u32 = 0;
        let st = HidP_GetUsageValue(HidP_Input, page, 0, usage, &mut v, pp_ptr(d), report.as_ptr(), report.len() as u32);
        (st == HIDP_STATUS_SUCCESS).then_some(v)
    }

    unsafe fn usages(d: &Device, page: u16, report: &mut [u8]) -> Option<Vec<u16>> {
        let mut list = [0u16; 32];
        let mut n: u32 = list.len() as u32;
        let st = HidP_GetUsages(HidP_Input, page, 0, list.as_mut_ptr(), &mut n, pp_ptr(d), report.as_mut_ptr(), report.len() as u32);
        (st == HIDP_STATUS_SUCCESS).then(|| list[..n as usize].to_vec())
    }

    /// Decodes one report into the merged pen state. Reports without
    /// digitizer usages (e.g. a pad's button report) only update tablet buttons.
    unsafe fn decode(d: &Device, report: &mut [u8], cur: &PenSample) -> Option<PenSample> {
        let mut s = *cur;
        let mut touched = false;
        if let Some(u) = usages(d, PAGE_DIGI, report) {
            let has = |x: u16| u.contains(&x);
            let eraser = has(U_ERASER);
            let tip = has(U_TIP);
            s.contact = tip || eraser;
            s.near = if d.has_in_range { has(U_IN_RANGE) || s.contact } else { true };
            let mut b = s.buttons & !(BTN_BARREL | BTN_ERASER);
            if has(U_BARREL) || has(U_SECONDARY_BARREL) {
                b |= BTN_BARREL;
            }
            if has(U_INVERT) || eraser {
                b |= BTN_ERASER;
            }
            s.buttons = b;
            if let Some(v) = value(d, PAGE_DESKTOP, 0x30, &d.x, report) { s.x = d.x.unit(v); }
            if let Some(v) = value(d, PAGE_DESKTOP, 0x31, &d.y, report) { s.y = d.y.unit(v); }
            s.pressure = if s.contact { value(d, PAGE_DIGI, U_PRESSURE, &d.pressure, report).map_or(1.0, |v| d.pressure.unit(v)) } else { 0.0 };
            if let Some(v) = value(d, PAGE_DIGI, U_TILT_X, &d.tilt_x, report) { s.tilt_x = d.tilt_x.degrees(v); }
            if let Some(v) = value(d, PAGE_DIGI, U_TILT_Y, &d.tilt_y, report) { s.tilt_y = d.tilt_y.degrees(v); }
            if !s.near {
                s = s.left();
                s.buttons = cur.buttons & !(BTN_BARREL | BTN_ERASER);
            }
            touched = true;
        }
        if let Some(u) = usages(d, PAGE_BUTTON, report) {
            let mut b = s.buttons & (BTN_BARREL | BTN_ERASER);
            for n in u {
                if (1..=14).contains(&n) {
                    b |= 1 << (n + 1);
                }
            }
            s.buttons = b;
            touched = true;
        }
        touched.then_some(s)
    }

    unsafe fn on_input(lparam: LPARAM) {
        let hsz = std::mem::size_of::<RAWINPUTHEADER>() as u32;
        let mut size: u32 = 0;
        GetRawInputData(lparam as _, RID_INPUT, std::ptr::null_mut(), &mut size, hsz);
        if size == 0 || size > 65536 {
            return;
        }
        let mut buf = vec![0u64; (size as usize + 7) / 8];
        if GetRawInputData(lparam as _, RID_INPUT, buf.as_mut_ptr() as _, &mut size, hsz) == u32::MAX {
            return;
        }
        let bytes = std::slice::from_raw_parts_mut(buf.as_mut_ptr() as *mut u8, size as usize);
        let header = &*(bytes.as_ptr() as *const RAWINPUTHEADER);
        if header.dwType != RIM_TYPEHID {
            return;
        }
        let h = header.hDevice as isize;
        let off = hsz as usize;
        if bytes.len() < off + 8 {
            return;
        }
        let each = u32::from_ne_bytes(bytes[off..off + 4].try_into().unwrap()) as usize;
        let count = u32::from_ne_bytes(bytes[off + 4..off + 8].try_into().unwrap()) as usize;
        let data = off + 8;
        if each == 0 || data + each * count > bytes.len() {
            return;
        }
        CACHE.with(|c| {
            let mut c = c.borrow_mut();
            let dev = c.entry(h).or_insert_with(|| open_device(h));
            let Some(d) = dev.as_ref() else { return };
            for i in 0..count {
                let rep = &mut bytes[data + i * each..data + (i + 1) * each];
                let next = CURRENT.with(|cur| decode(d, rep, &cur.borrow()));
                if let Some(s) = next {
                    CURRENT.with(|cur| *cur.borrow_mut() = s);
                    if let Some(tx) = SENDER.get() {
                        let _ = tx.send(RawEvent::Pen(s));
                    }
                }
            }
        });
    }

    unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        match msg {
            WM_INPUT => on_input(lparam),
            WM_INPUT_DEVICE_CHANGE if wparam as u32 == GIDC_REMOVAL => {
                // Forget the device; if the pen was near, it is gone now.
                CACHE.with(|c| c.borrow_mut().remove(&(lparam as isize)));
                let left = CURRENT.with(|cur| {
                    let mut cur = cur.borrow_mut();
                    let was = cur.near;
                    *cur = cur.left();
                    was.then_some(*cur)
                });
                if let (Some(s), Some(tx)) = (left, SENDER.get()) {
                    let _ = tx.send(RawEvent::Pen(s));
                }
            }
            _ => {}
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    /// Starts the Raw Input listener on its own thread. Detected device names are added to `devices`.
    pub fn start(tx: Sender<RawEvent>, devices: Arc<RwLock<Vec<String>>>) -> Result<(), String> {
        let _ = SENDER.set(tx);
        let _ = DEVICES.set(devices);
        let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(), String>>();
        std::thread::Builder::new()
            .name("pen-input".into())
            .spawn(move || unsafe {
                THREAD_ID.store(GetCurrentThreadId(), Ordering::SeqCst);
                let inst = GetModuleHandleW(std::ptr::null());
                let class: Vec<u16> = "HandStagePenInput\0".encode_utf16().collect();
                let wc = WNDCLASSW { lpfnWndProc: Some(wndproc), hInstance: inst, lpszClassName: class.as_ptr(), ..std::mem::zeroed() };
                RegisterClassW(&wc);
                let hwnd = CreateWindowExW(0, class.as_ptr(), class.as_ptr(), 0, 0, 0, 0, 0, HWND_MESSAGE, std::ptr::null_mut(), inst, std::ptr::null());
                if hwnd.is_null() {
                    let _ = ready_tx.send(Err(format!("pen window: {}", std::io::Error::last_os_error())));
                    return;
                }
                // Pen (0x02) is what external tablets and Surface pens report; some report Digitizer (0x01).
                let rid = [0x02u16, 0x01].map(|usage| RAWINPUTDEVICE { usUsagePage: PAGE_DIGI, usUsage: usage, dwFlags: RIDEV_INPUTSINK | RIDEV_DEVNOTIFY, hwndTarget: hwnd });
                if RegisterRawInputDevices(rid.as_ptr(), rid.len() as u32, std::mem::size_of::<RAWINPUTDEVICE>() as u32) == 0 {
                    let _ = ready_tx.send(Err(format!("RegisterRawInputDevices: {}", std::io::Error::last_os_error())));
                    return;
                }
                let _ = ready_tx.send(Ok(()));
                let mut msg: MSG = std::mem::zeroed();
                while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                    DispatchMessageW(&msg);
                }
            })
            .map_err(|e| e.to_string())?;
        ready_rx
            .recv_timeout(std::time::Duration::from_secs(5))
            .map_err(|_| "Pen input thread did not start".to_string())?
    }

    pub fn stop() {
        let id = THREAD_ID.load(Ordering::SeqCst);
        if id != 0 {
            unsafe {
                PostThreadMessageW(id, WM_QUIT, 0, 0);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn near(x: f32) -> PenSample {
        PenSample { near: true, x, y: 0.5, ..Default::default() }
    }

    #[test]
    fn discrete_changes_go_out_immediately_motion_is_throttled() {
        let mut t = PenTracker::default();
        assert_eq!(t.feed(near(0.1), 0, 16).unwrap().1, "enter");
        assert!(t.feed(near(0.2), 5, 16).is_none(), "motion within the period waits");
        let down = PenSample { contact: true, pressure: 0.4, ..near(0.2) };
        assert_eq!(t.feed(down, 6, 16).unwrap().1, "down", "contact is never throttled");
        let harder = PenSample { pressure: 0.8, ..down };
        assert!(t.feed(harder, 10, 16).is_none());
        assert_eq!(t.wait_ms(10, 16), Some(12));
        let (s, k) = t.tick(22, 16).unwrap();
        assert_eq!((k, s.pressure), ("move", 0.8), "pending motion is flushed by the timer");
        assert!(t.tick(30, 16).is_none(), "nothing pending");
        let barrel = PenSample { buttons: BTN_BARREL, ..harder };
        assert_eq!(t.feed(barrel, 31, 16).unwrap().1, "button");
        assert_eq!(t.feed(PenSample { contact: false, pressure: 0.0, ..barrel }, 32, 16).unwrap().1, "up");
        assert_eq!(t.feed(near(0.3).left(), 33, 16).unwrap().1, "leave");
    }

    #[test]
    fn identical_reports_send_nothing_and_quiet_devices_leave() {
        let mut t = PenTracker::default();
        t.feed(near(0.5), 0, 16);
        assert!(t.feed(near(0.5), 100, 16).is_none());
        assert!(t.near());
        assert!(t.tick(LEAVE_AFTER_MS - 1 + 100, 16).is_none());
        let (s, k) = t.tick(LEAVE_AFTER_MS + 100, 16).unwrap();
        assert_eq!(k, "leave");
        assert!(!s.near && s.x == 0.5, "leaving keeps the last position");
        assert!(!t.near());
        assert_eq!(t.wait_ms(2000, 16), None);
    }

    #[test]
    fn resync_resends_the_current_state() {
        let mut t = PenTracker::default();
        t.feed(near(0.5), 0, 16);
        t.request_resync();
        assert_eq!(t.feed(near(0.5), 1, 16).unwrap().1, "enter", "after an overlay reset the pen re-enters");
    }

    #[test]
    fn message_hides_position_in_privacy_mode() {
        let s = PenSample { near: true, contact: true, pressure: 0.123456, x: 0.25, y: 0.75, tilt_x: 20.0, tilt_y: -10.0, buttons: BTN_BARREL | (1 << 2) };
        let m: serde_json::Value = serde_json::from_str(&message(&s, "down", true)).unwrap();
        assert_eq!(m["t"], "x");
        assert_eq!(m["dev"], "pen");
        assert_eq!(m["s"]["p"], 0.1235);
        assert_eq!(m["s"]["x"], 0.25);
        assert_eq!(m["s"]["b"], serde_json::json!(["barrel", "tablet1"]));
        let p: serde_json::Value = serde_json::from_str(&message(&s, "down", false)).unwrap();
        assert!(p["s"].get("x").is_none() && p["s"].get("y").is_none());
        assert_eq!(p["s"]["c"], 1);
    }

    #[test]
    fn hid_value_scaling() {
        // 8-bit signed tilt, logical -90..90, physical -9000..9000 with exponent -2 (0xE)
        let tilt = ValueRange { present: true, bits: 8, log_min: -90, log_max: 90, phys_min: -9000, phys_max: 9000, exp: 0xE };
        assert_eq!(tilt.logical(246), -10);
        assert!((tilt.degrees(246) + 10.0).abs() < 1e-3);
        // no physical range: logical extent maps to ±90°
        let bare = ValueRange { present: true, bits: 16, log_min: -60, log_max: 60, ..Default::default() };
        assert!((bare.degrees(30) - 45.0).abs() < 1e-3);
        // nonsense physical units fall back too
        let odd = ValueRange { present: true, bits: 16, log_min: -127, log_max: 127, phys_min: -127, phys_max: 127, exp: 2 };
        assert!((odd.degrees(127) - 90.0).abs() < 1e-3);
        // pressure 0..8191
        let p = ValueRange { present: true, bits: 13, log_min: 0, log_max: 8191, ..Default::default() };
        assert!((p.unit(8191) - 1.0).abs() < 1e-6 && p.unit(0) == 0.0);
        assert!((p.unit(4096) - 0.5).abs() < 1e-3);
    }

    #[test]
    fn button_name_bits() {
        assert_eq!(button_names(0), Vec::<String>::new());
        assert_eq!(button_names(BTN_ERASER | (1 << 3) | (1 << 15)), vec!["eraser", "tablet2", "tablet14"]);
    }
}
