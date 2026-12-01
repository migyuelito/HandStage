import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X, Keyboard as KeyboardIcon } from "lucide-react";
import { comboLabel, keyLabel, normalizeModifier, sortHotkey } from "../../shared/keys";
import { api } from "../api";
import { VirtualKeyboard } from "./VirtualKeyboard";

export function Card({ title, actions, children, className = "" }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          {title && <h3>{title}</h3>}
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className={`toggle ${disabled ? "disabled" : ""}`}>
      <span className="toggle-text">
        {label && <span className="toggle-label">{label}</span>}
        {hint && <span className="hint">{hint}</span>}
      </span>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" aria-hidden />
    </label>
  );
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export function NumberInput({ value, onChange, min, max, step = 1, suffix, width }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; suffix?: string; width?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(+value.toFixed(3))), [value]);
  const commit = (t: string) => {
    let n = parseFloat(t);
    if (!Number.isFinite(n)) { setText(String(value)); return; }
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    onChange(n);
  };
  return (
    <span className={`num ${suffix ? "has-suffix" : ""}`} style={width ? { width } : undefined}>
      <input
        type="number" value={text} step={step} min={min} max={max}
        onChange={(e) => { setText(e.target.value); if (e.target.value !== "" && Number.isFinite(parseFloat(e.target.value))) commit(e.target.value); }}
        onBlur={(e) => commit(e.target.value)}
      />
      {suffix && <span className="suffix">{suffix}</span>}
    </span>
  );
}

export function Slider({ value, onChange, min, max, step = 0.01, format }: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; format?: (v: number) => string }) {
  return (
    <span className="slider">
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
      <span className="slider-val">{format ? format(value) : value}</span>
    </span>
  );
}

export function Select<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; className?: string }) {
  return (
    <select className={className} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Modal({ title, onClose, children, wide, footer }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && !(e.target as HTMLElement)?.closest?.(".capturing") && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  // portal: a page column with its own stacking context (the Rig Editor canvas) can no longer draw over the dialog
  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : ""}`}>
        <header className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} title="Close"><X size={18} /></button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <strong>{title}</strong>
      {children && <div className="hint">{children}</div>}
    </div>
  );
}

export function KeyChip({ code, onRemove }: { code: string; onRemove?: () => void }) {
  return (
    <span className="keychip">
      {keyLabel(code)}
      {onRemove && <button onClick={onRemove} title="Remove"><X size={12} /></button>}
    </span>
  );
}

/**
 * Click, then press a key (mode "key") or a combination (mode "combo" /
 * "hotkey"). Global HandStage hotkeys are suspended while capturing so they
 * don't fire. Keys Windows reserves (Win+L, PrintScreen…) can be picked from
 * the on-screen keyboard instead.
 */
export function KeyCapture({ value, onChange, mode = "key", placeholder = "Click to set" }: { value: string[]; onChange: (keys: string[]) => void; mode?: "key" | "combo" | "hotkey"; placeholder?: string }) {
  const [capturing, setCapturing] = useState(false);
  const [held, setHeld] = useState<string[]>([]);
  const [picker, setPicker] = useState(false);
  const collected = useRef<Set<string>>(new Set());
  const down = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!capturing) return;
    api.setHotkeysSuspended(true).catch(() => {});
    collected.current = new Set();
    down.current = new Set();
    setHeld([]);
    const norm = (c: string) => (mode === "hotkey" ? normalizeModifier(c) : c);
    const kd = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!e.code) return;
      if (mode === "key") {
        onChange([e.code]);
        setCapturing(false);
        return;
      }
      down.current.add(e.code);
      collected.current.add(norm(e.code));
      setHeld(sortHotkey([...collected.current]));
    };
    const ku = (e: KeyboardEvent) => {
      e.preventDefault();
      down.current.delete(e.code);
      if (down.current.size === 0 && collected.current.size > 0) {
        onChange(mode === "hotkey" ? sortHotkey([...collected.current]) : [...collected.current]);
        setCapturing(false);
      }
    };
    window.addEventListener("keydown", kd, true);
    window.addEventListener("keyup", ku, true);
    return () => {
      window.removeEventListener("keydown", kd, true);
      window.removeEventListener("keyup", ku, true);
      api.setHotkeysSuspended(false).catch(() => {});
    };
  }, [capturing, mode, onChange]);

  const shown = capturing ? (held.length ? comboLabel(held) : mode === "key" ? "Press a key…" : "Press keys, then release…") : value.length ? comboLabel(value) : placeholder;
  return (
    <span className={`keycap-input ${capturing ? "capturing" : ""}`}>
      <button type="button" className="keycap-btn" onClick={() => setCapturing((c) => !c)} onBlur={() => setCapturing(false)}>
        {shown}
      </button>
      <button type="button" className="icon-btn small" title="Pick from on-screen keyboard" onClick={() => setPicker(true)}>
        <KeyboardIcon size={15} />
      </button>
      {picker && (
        <Modal title={mode === "key" ? "Pick a key" : "Pick keys"} wide onClose={() => setPicker(false)}
          footer={mode !== "key" && <button className="btn primary" onClick={() => setPicker(false)}>Done</button>}>
          <VirtualKeyboard
            selected={new Set(value)}
            onKey={(code) => {
              if (mode === "key") { onChange([code]); setPicker(false); return; }
              const c = mode === "hotkey" ? normalizeModifier(code) : code;
              const s = new Set(value);
              s.has(c) ? s.delete(c) : s.add(c);
              onChange(mode === "hotkey" ? sortHotkey([...s]) : [...s]);
            }}
          />
        </Modal>
      )}
    </span>
  );
}

export function ConfirmButton({ onConfirm, children, className = "btn danger", confirmText = "Click again to confirm" }: { onConfirm: () => void; children: ReactNode; className?: string; confirmText?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button className={className} onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}>
      {armed ? confirmText : children}
    </button>
  );
}
