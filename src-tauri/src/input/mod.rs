//! Input engine: turns raw hook events into privacy-filtered visual events.
//!
//! Pipeline:  hook thread ──(RawEvent)──▶ processor thread ──▶ broadcast (WebSocket)
//!
//! Privacy guarantees enforced here:
//! * No history: only the set of *currently held* keys is kept in memory.
//! * Nothing is written to disk and nothing is sent off this machine.
//! * A key identity is only broadcast if the active preset maps it (directly,
//!   in a combo, or through a group). Every other key produces at most an
//!   anonymous "any key" pulse. In privacy mode, *all* keys are anonymous.
//! * Excluded keys and excluded combos produce nothing at all.
//! * Pause / emergency stop silences everything except hotkey matching (so
//!   the resume hotkey keeps working).

pub mod keymap;
pub mod pen;

#[cfg(windows)]
pub mod hook;

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

use serde_json::json;

use crate::state::Shared;

#[cfg(windows)]
pub use hook::RawEvent;

/// True while the pen is near the tablet and should mute mouse clicks/movement (see Settings.pen_mutes_mouse).
pub static PEN_NEAR: AtomicBool = AtomicBool::new(false);
/// True once the Raw Input pen listener is running.
static PEN_ACTIVE: AtomicBool = AtomicBool::new(false);

pub fn pen_active() -> bool {
    PEN_ACTIVE.load(Ordering::SeqCst)
}

pub fn hooks_active() -> bool {
    #[cfg(windows)]
    {
        hook::HOOKS_ACTIVE.load(Ordering::SeqCst)
    }
    #[cfg(not(windows))]
    {
        false
    }
}

pub fn screen_rect() -> (i32, i32, i32, i32) {
    #[cfg(windows)]
    {
        hook::virtual_screen()
    }
    #[cfg(not(windows))]
    {
        (0, 0, 1920, 1080)
    }
}

pub fn button_name(b: u8) -> &'static str {
    match b {
        0 => "left",
        1 => "right",
        2 => "middle",
        3 => "x1",
        _ => "x2",
    }
}

/// Starts the hook + processor + mouse-position sampler.
#[cfg(windows)]
pub fn start(state: Shared) {
    let (tx, rx) = mpsc::channel::<RawEvent>();
    let pen_tx = tx.clone();
    if let Err(e) = hook::start(tx) {
        state.diag("error", format!("Global input hooks could not be installed: {e}"));
        *state.hook_error.write() = Some(e);
        return;
    }
    state.diag("info", "Global keyboard and mouse hooks installed");
    // Pen / tablet: optional; keyboard and mouse work without it.
    match pen::raw::start(pen_tx, state.pen_devices.clone()) {
        Ok(()) => {
            PEN_ACTIVE.store(true, Ordering::SeqCst);
            state.diag("info", "Pen / tablet listener started (Raw Input digitizer)");
        }
        Err(e) => state.diag("warn", format!("Pen / tablet input unavailable: {e}")),
    }

    let st = state.clone();
    std::thread::Builder::new()
        .name("input-processor".into())
        .spawn(move || Processor::new(st).run(rx))
        .expect("spawn input processor");

    // Mouse position sampler: the hook only stores the latest position in
    // atomics; we broadcast at a fixed rate and only when it actually moved.
    let st = state.clone();
    std::thread::Builder::new()
        .name("mouse-sampler".into())
        .spawn(move || {
            let mut last_seq = 0u64;
            loop {
                let hz = st.settings.read().mouse_pos_hz.clamp(10, 240);
                std::thread::sleep(Duration::from_micros(1_000_000 / hz as u64));
                let seq = hook::MOUSE_SEQ.load(Ordering::Relaxed);
                if seq == last_seq || PEN_NEAR.load(Ordering::Relaxed) {
                    continue;
                }
                last_seq = seq;
                let allowed = {
                    let s = st.settings.read();
                    !s.tracking_paused && s.mouse_move_enabled
                };
                if allowed && st.tx.receiver_count() > 0 {
                    let x = hook::MOUSE_X.load(Ordering::Relaxed);
                    let y = hook::MOUSE_Y.load(Ordering::Relaxed);
                    st.broadcast_raw(&format!(r#"{{"t":"p","x":{x},"y":{y}}}"#));
                }
            }
        })
        .expect("spawn mouse sampler");
}

#[cfg(not(windows))]
pub fn start(state: Shared) {
    state.diag("error", "Global input hooks are only implemented for Windows in this version");
    *state.hook_error.write() = Some("Unsupported operating system".into());
}

pub fn stop() {
    #[cfg(windows)]
    {
        hook::stop();
        pen::raw::stop();
    }
}

#[cfg(windows)]
struct Processor {
    state: Shared,
    /// Every physically held key -> its virtual-key code. Needed for hotkeys
    /// and stuck-key repair. In memory only; cleared as keys are released.
    down: HashMap<String, u32>,
    /// Held keys whose identity was broadcast (so we send matching key-ups).
    sent: HashSet<String>,
    /// Held keys counted towards the anonymous "any key" state.
    any: HashSet<String>,
    buttons: HashSet<u8>,
    muted_by_combo: bool,
    pen: pen::PenTracker,
    /// A non-neutral pen state was broadcast (so a neutral one is owed when muting).
    pen_live: bool,
    t0: Instant,
}

#[cfg(windows)]
impl Processor {
    fn new(state: Shared) -> Self {
        Processor { state, down: HashMap::new(), sent: HashSet::new(), any: HashSet::new(), buttons: HashSet::new(), muted_by_combo: false, pen: pen::PenTracker::default(), pen_live: false, t0: Instant::now() }
    }

    fn run(mut self, rx: mpsc::Receiver<RawEvent>) {
        let mut last_check = Instant::now();
        loop {
            let wait = self.pen.wait_ms(self.now_ms(), self.pen_period()).unwrap_or(250).clamp(1, 250);
            match rx.recv_timeout(Duration::from_millis(wait)) {
                Ok(ev) => self.handle(ev),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
            let (now, period) = (self.now_ms(), self.pen_period());
            if self.state.pen_resync.swap(false, Ordering::SeqCst) {
                self.pen.request_resync();
            }
            if let Some((s, kind)) = self.pen.tick(now, period) {
                self.pen_out(s, kind);
            }
            if last_check.elapsed() >= Duration::from_millis(250) {
                last_check = Instant::now();
                self.repair_stuck_keys();
            }
        }
    }

    fn handle(&mut self, ev: RawEvent) {
        match ev {
            RawEvent::Key { vk, scan, extended, down } => {
                // 0x2A/0x36 with E0 are "fake shifts" Windows injects around
                // navigation keys; scan codes > 0xFF are AltGr's fake Ctrl.
                if extended && (scan == 0x2A || scan == 0x36) || scan > 0xFF {
                    return;
                }
                let code = match keymap::code_from_scan(scan, extended) {
                    Some(c) if scan != 0 => c.to_string(),
                    _ => match keymap::code_from_vk(vk) {
                        Some(c) => c,
                        None => return,
                    },
                };
                if down {
                    // Auto-repeat: Windows resends key-down while held; we only
                    // care about the transition.
                    if self.down.insert(code.clone(), vk).is_some() {
                        return;
                    }
                    self.check_hotkeys();
                    self.key_changed(&code, true);
                } else {
                    if self.down.remove(&code).is_none() {
                        return;
                    }
                    self.key_changed(&code, false);
                }
            }
            RawEvent::Pen(s) => {
                if self.state.pen_resync.swap(false, Ordering::SeqCst) {
                    self.pen.request_resync();
                }
                let (now, period) = (self.now_ms(), self.pen_period());
                if let Some((s, kind)) = self.pen.feed(s, now, period) {
                    self.pen_out(s, kind);
                }
                self.update_pen_near();
            }
            RawEvent::Button { button, down } => {
                // A pen tap arrives as a left click (barrel = right click): ignore presses while the pen is near.
                // Releases always go through so a real mouse button never sticks.
                if down && PEN_NEAR.load(Ordering::Relaxed) {
                    return;
                }
                let changed = if down { self.buttons.insert(button) } else { self.buttons.remove(&button) };
                if !changed {
                    return;
                }
                let name = button_name(button);
                {
                    let mut h = self.state.held.lock();
                    if down { h.buttons.insert(name.to_string()); } else { h.buttons.remove(name); }
                }
                let ok = {
                    let s = self.state.settings.read();
                    !s.tracking_paused && s.mouse_buttons_enabled
                };
                if ok || !down {
                    self.state.broadcast_raw(&json!({ "t": "m", "b": name, "d": down as u8 }).to_string());
                }
            }
            RawEvent::Wheel { delta, horizontal } => {
                let ok = {
                    let s = self.state.settings.read();
                    !s.tracking_paused && s.scroll_enabled
                };
                if ok && delta != 0 {
                    let dir = match (horizontal, delta > 0) {
                        (false, true) => "up",
                        (false, false) => "down",
                        (true, true) => "right",
                        (true, false) => "left",
                    };
                    self.state.broadcast_raw(&format!(r#"{{"t":"w","dir":"{dir}"}}"#));
                }
            }
        }
    }

    fn now_ms(&self) -> u64 {
        self.t0.elapsed().as_millis() as u64
    }

    fn pen_period(&self) -> u64 {
        1000 / self.state.settings.read().mouse_pos_hz.clamp(10, 240) as u64
    }

    fn update_pen_near(&self) {
        let mute = {
            let s = self.state.settings.read();
            s.pen_enabled && s.pen_mutes_mouse && !s.tracking_paused
        };
        PEN_NEAR.store(mute && self.pen.near(), Ordering::Relaxed);
    }

    /// Broadcasts a pen state, unless pen tracking is off or paused. While
    /// blocked, one neutral state goes out so nothing stays "touching" on stream.
    fn pen_out(&mut self, s: pen::PenSample, kind: &str) {
        self.update_pen_near();
        let (blocked, privacy) = {
            let st = self.state.settings.read();
            (st.tracking_paused || !st.pen_enabled, st.privacy_mode)
        };
        if blocked {
            if self.pen_live {
                self.pen_live = false;
                self.state.broadcast_raw(&pen::message(&s.left(), "leave", !privacy));
            }
            self.pen.request_resync(); // resend the real state once unblocked
            return;
        }
        self.pen_live = s.near || s.contact || s.buttons != 0;
        self.state.broadcast_raw(&pen::message(&s, kind, !privacy));
    }

    fn key_changed(&mut self, code: &str, down: bool) {
        let st = self.state.clone();
        let (paused, kb, privacy) = {
            let s = st.settings.read();
            (s.tracking_paused, s.keyboard_enabled, s.privacy_mode)
        };
        let f = st.filter.read();

        // Mute everything while an excluded combo is held.
        let combo_active = f.excluded_combos.iter().any(|c| !c.is_empty() && c.iter().all(|k| self.held_normalized(k)));
        if combo_active && !self.muted_by_combo {
            self.muted_by_combo = true;
            drop(f);
            self.release_all_sent();
            return;
        }
        if !combo_active {
            self.muted_by_combo = false;
        }

        if down {
            let blocked = paused || !kb || self.muted_by_combo || f.excluded.contains(code) || f.excluded.contains(keymap::normalize_for_hotkey(code));
            if blocked {
                return;
            }
            let identify = !privacy && f.relevant.contains(code);
            drop(f);
            self.any.insert(code.to_string());
            let any_count = self.any.len();
            st.held.lock().any = any_count;
            if identify {
                self.sent.insert(code.to_string());
                st.held.lock().keys.insert(code.to_string());
                st.broadcast_raw(&json!({ "t": "k", "c": code, "d": 1, "n": any_count }).to_string());
            } else {
                st.broadcast_raw(&format!(r#"{{"t":"a","d":1,"n":{any_count}}}"#));
            }
        } else {
            drop(f);
            // Releases always go out for anything we announced, even when
            // paused meanwhile, so nothing gets stuck in the overlay.
            let was_any = self.any.remove(code);
            let any_count = self.any.len();
            if was_any {
                st.held.lock().any = any_count;
            }
            if self.sent.remove(code) {
                st.held.lock().keys.remove(code);
                st.broadcast_raw(&json!({ "t": "k", "c": code, "d": 0, "n": any_count }).to_string());
            } else if was_any {
                st.broadcast_raw(&format!(r#"{{"t":"a","d":0,"n":{any_count}}}"#));
            }
        }
    }

    fn release_all_sent(&mut self) {
        let sent: Vec<String> = self.sent.drain().collect();
        self.any.clear();
        {
            let mut h = self.state.held.lock();
            h.keys.clear();
            h.any = 0;
        }
        for code in sent {
            self.state.broadcast_raw(&json!({ "t": "k", "c": code, "d": 0, "n": 0 }).to_string());
        }
        self.state.broadcast_raw(r#"{"t":"a","d":0,"n":0}"#);
    }

    fn held_normalized(&self, key: &str) -> bool {
        self.down.keys().any(|k| k == key || keymap::normalize_for_hotkey(k) == key)
    }

    fn check_hotkeys(&mut self) {
        if self.state.hotkeys_suspended.load(Ordering::Relaxed) {
            return;
        }
        let held: HashSet<&str> = self.down.keys().map(|k| keymap::normalize_for_hotkey(k)).collect();
        let hit = {
            let s = self.state.settings.read();
            s.hotkeys
                .iter()
                .filter(|h| h.enabled && !h.keys.is_empty())
                .find(|h| h.keys.len() == held.len() && h.keys.iter().all(|k| held.contains(k.as_str())))
                .map(|h| (h.action.clone(), h.arg.clone()))
        };
        if let Some((action, arg)) = hit {
            let st = self.state.clone();
            // Run actions off the input thread so file IO never delays input.
            std::thread::spawn(move || {
                if let Err(e) = crate::actions::perform(&st, &action, arg.as_deref()) {
                    st.diag("warn", format!("Hotkey action '{action}' failed: {e}"));
                }
            });
        }
    }

    /// If a key-up was swallowed (lock screen, UAC prompt, focus to an elevated
    /// window), ask Windows whether the key is still down and release it.
    fn repair_stuck_keys(&mut self) {
        let stuck: Vec<String> = self.down.iter().filter(|(_, vk)| !hook::is_vk_down(**vk)).map(|(c, _)| c.clone()).collect();
        for code in stuck {
            self.down.remove(&code);
            self.key_changed(&code, false);
        }
        let stuck_buttons: Vec<u8> = self
            .buttons
            .iter()
            .copied()
            .filter(|b| {
                let vk = match b { 0 => 0x01, 1 => 0x02, 2 => 0x04, 3 => 0x05, _ => 0x06 };
                !hook::is_vk_down(vk)
            })
            .collect();
        for b in stuck_buttons {
            self.handle(RawEvent::Button { button: b, down: false });
        }
    }
}
