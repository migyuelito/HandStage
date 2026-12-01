//! Windows low-level keyboard & mouse hooks.
//!
//! Design rules (important for games and for privacy):
//! * The hook callbacks do the absolute minimum: copy a few integers into a
//!   channel (or atomics for mouse movement) and immediately call
//!   `CallNextHookEx`. Input is never blocked, modified or delayed.
//! * Nothing here knows about text. Only scan codes / button identities are
//!   forwarded, and the processor decides what (if anything) leaves the process.

use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::Sender;
use std::sync::OnceLock;

use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Threading::GetCurrentThreadId;
use windows_sys::Win32::UI::WindowsAndMessaging::*;

#[derive(Debug, Clone, Copy)]
pub enum RawEvent {
    Key { vk: u32, scan: u32, extended: bool, down: bool },
    Button { button: u8, down: bool },
    Wheel { delta: i32, horizontal: bool },
    /// Decoded pen / tablet report (from the Raw Input thread, see pen.rs).
    Pen(super::pen::PenSample),
}

static SENDER: OnceLock<Sender<RawEvent>> = OnceLock::new();

/// Latest cursor position (physical screen pixels). Written by the hook,
/// sampled by the position broadcaster at a fixed rate.
pub static MOUSE_X: AtomicI32 = AtomicI32::new(0);
pub static MOUSE_Y: AtomicI32 = AtomicI32::new(0);
pub static MOUSE_SEQ: AtomicU64 = AtomicU64::new(0);
pub static HOOK_THREAD_ID: AtomicU32 = AtomicU32::new(0);
pub static HOOKS_ACTIVE: AtomicBool = AtomicBool::new(false);

unsafe extern "system" fn keyboard_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let info = unsafe { &*(lparam as *const KBDLLHOOKSTRUCT) };
        let msg = wparam as u32;
        let down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
        let up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
        if down || up {
            if let Some(tx) = SENDER.get() {
                let _ = tx.send(RawEvent::Key {
                    vk: info.vkCode,
                    scan: info.scanCode,
                    extended: info.flags & LLKHF_EXTENDED != 0,
                    down,
                });
            }
        }
    }
    unsafe { CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam) }
}

unsafe extern "system" fn mouse_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let info = unsafe { &*(lparam as *const MSLLHOOKSTRUCT) };
        let msg = wparam as u32;
        if msg == WM_MOUSEMOVE {
            MOUSE_X.store(info.pt.x, Ordering::Relaxed);
            MOUSE_Y.store(info.pt.y, Ordering::Relaxed);
            MOUSE_SEQ.fetch_add(1, Ordering::Relaxed);
        } else if let Some(tx) = SENDER.get() {
            let hi = ((info.mouseData >> 16) & 0xFFFF) as u16;
            let ev = match msg {
                WM_LBUTTONDOWN => Some(RawEvent::Button { button: 0, down: true }),
                WM_LBUTTONUP => Some(RawEvent::Button { button: 0, down: false }),
                WM_RBUTTONDOWN => Some(RawEvent::Button { button: 1, down: true }),
                WM_RBUTTONUP => Some(RawEvent::Button { button: 1, down: false }),
                WM_MBUTTONDOWN => Some(RawEvent::Button { button: 2, down: true }),
                WM_MBUTTONUP => Some(RawEvent::Button { button: 2, down: false }),
                WM_XBUTTONDOWN => Some(RawEvent::Button { button: 2 + hi as u8, down: true }),
                WM_XBUTTONUP => Some(RawEvent::Button { button: 2 + hi as u8, down: false }),
                WM_MOUSEWHEEL => Some(RawEvent::Wheel { delta: hi as i16 as i32, horizontal: false }),
                WM_MOUSEHWHEEL => Some(RawEvent::Wheel { delta: hi as i16 as i32, horizontal: true }),
                _ => None,
            };
            if let Some(ev) = ev {
                let _ = tx.send(ev);
            }
        }
    }
    unsafe { CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam) }
}

/// Installs both hooks on a dedicated thread with its own message loop.
/// Returns an error string if Windows refuses to install a hook.
pub fn start(tx: Sender<RawEvent>) -> Result<(), String> {
    let _ = SENDER.set(tx);
    let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(), String>>();
    std::thread::Builder::new()
        .name("input-hook".into())
        .spawn(move || unsafe {
            HOOK_THREAD_ID.store(GetCurrentThreadId(), Ordering::SeqCst);
            let module = GetModuleHandleW(std::ptr::null());
            let kb = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_proc), module, 0);
            let ms = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), module, 0);
            if kb.is_null() || ms.is_null() {
                let err = std::io::Error::last_os_error();
                if !kb.is_null() {
                    UnhookWindowsHookEx(kb);
                }
                if !ms.is_null() {
                    UnhookWindowsHookEx(ms);
                }
                let _ = ready_tx.send(Err(format!("SetWindowsHookEx failed: {err}")));
                return;
            }
            HOOKS_ACTIVE.store(true, Ordering::SeqCst);
            let _ = ready_tx.send(Ok(()));
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            UnhookWindowsHookEx(kb);
            UnhookWindowsHookEx(ms);
            HOOKS_ACTIVE.store(false, Ordering::SeqCst);
        })
        .map_err(|e| e.to_string())?;
    ready_rx
        .recv_timeout(std::time::Duration::from_secs(5))
        .map_err(|_| "Input hook thread did not start".to_string())?
}

/// Removes the hooks (called on application exit).
pub fn stop() {
    let id = HOOK_THREAD_ID.load(Ordering::SeqCst);
    if id != 0 {
        unsafe {
            PostThreadMessageW(id, WM_QUIT, 0, 0);
        }
    }
}

/// True if the given virtual key is physically down right now. Used to repair
/// "stuck" keys whose release was swallowed (e.g. by the lock screen / UAC).
pub fn is_vk_down(vk: u32) -> bool {
    unsafe {
        windows_sys::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(vk as i32) as u16 & 0x8000
            != 0
    }
}

/// Bounding rectangle of all monitors (physical pixels): x, y, width, height.
pub fn virtual_screen() -> (i32, i32, i32, i32) {
    unsafe {
        (
            GetSystemMetrics(SM_XVIRTUALSCREEN),
            GetSystemMetrics(SM_YVIRTUALSCREEN),
            GetSystemMetrics(SM_CXVIRTUALSCREEN).max(1),
            GetSystemMetrics(SM_CYVIRTUALSCREEN).max(1),
        )
    }
}
