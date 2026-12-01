import { KEYBOARD_ROWS, NAV_ROWS, NUMPAD_ROWS, keyLabel, type VKey } from "../../shared/keys";

interface Props {
  selected?: Set<string>;
  /** Keys currently held (live highlight). */
  active?: Set<string>;
  /** Keys referenced by mappings (subtle marker). */
  mapped?: Set<string>;
  onKey?: (code: string) => void;
  /** Press-and-hold simulation. */
  onPress?: (code: string, down: boolean) => void;
  compact?: boolean;
  /** Tint keys (e.g. by keyboard zone colour). */
  colors?: Map<string, string>;
}

export function VirtualKeyboard({ selected, active, mapped, onKey, onPress, compact, colors }: Props) {
  const U = compact ? 30 : 38;
  const block = (rows: VKey[][], key: string) => (
    <div className="vk-block" key={key}>
      {rows.map((row, ri) => (
        <div className="vk-row" key={ri} style={{ height: U }}>
          {row.map((k) => {
            const cls = ["vk-key", selected?.has(k.code) && "sel", active?.has(k.code) && "on", mapped?.has(k.code) && "mapped"].filter(Boolean).join(" ");
            return (
              <button
                type="button"
                key={k.code}
                className={cls}
                title={k.code}
                style={{ width: (k.w ?? 1) * U - 4, marginLeft: (k.gap ?? 0) * U, ...(colors?.has(k.code) && !active?.has(k.code) ? { background: colors.get(k.code) + "55", borderColor: colors.get(k.code) } : {}) }}
                onClick={() => onKey?.(k.code)}
                onPointerDown={(e) => {
                  if (!onPress) return;
                  (e.target as HTMLElement).setPointerCapture(e.pointerId);
                  onPress(k.code, true);
                }}
                onPointerUp={() => onPress?.(k.code, false)}
                onPointerCancel={() => onPress?.(k.code, false)}
              >
                {keyLabel(k.code)}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
  return (
    <div className={`vk ${compact ? "compact" : ""}`}>
      {block(KEYBOARD_ROWS, "main")}
      {block(NAV_ROWS, "nav")}
      {block(NUMPAD_ROWS, "num")}
    </div>
  );
}
