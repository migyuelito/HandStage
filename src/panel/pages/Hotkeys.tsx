import { Plus, Trash2, AlertTriangle, Info } from "lucide-react";
import { uid } from "../../shared/schema";
import { comboLabel } from "../../shared/keys";
import type { Hotkey, Preset } from "../../shared/types";
import { componentOptions } from "../../shared/rig";
import { Card, KeyCapture, Toggle } from "../components/ui";
import { useStore } from "../store";

export const ACTIONS: { value: string; label: string; arg?: "preset" | "artSet" | "element" | "layer" | "manual" | "view" | "hand" | "handAnchor" }[] = [
  { value: "toggleOverlay", label: "Show / hide overlay" },
  { value: "pauseTracking", label: "Pause / resume tracking" },
  { value: "resumeTracking", label: "Resume tracking" },
  { value: "emergencyStop", label: "Emergency stop" },
  { value: "toggleKeyboard", label: "Toggle keyboard tracking" },
  { value: "toggleMouse", label: "Toggle mouse tracking" },
  { value: "toggleAnimations", label: "Toggle animations" },
  { value: "togglePrivacy", label: "Toggle privacy mode" },
  { value: "toggleStreamSafe", label: "Toggle stream-safe mode" },
  { value: "nextPreset", label: "Next preset" },
  { value: "switchPreset", label: "Switch to preset…", arg: "preset" },
  { value: "nextView", label: "Next view" },
  { value: "switchView", label: "Switch to view…", arg: "view" },
  { value: "handGoTo", label: "Send a hand to an anchor…", arg: "handAnchor" },
  { value: "handAuto", label: "Hand back to automatic…", arg: "hand" },
  { value: "nextArtSet", label: "Next theme" },
  { value: "switchArtSet", label: "Switch to theme…", arg: "artSet" },
  { value: "toggleElement", label: "Toggle component…", arg: "element" },
  { value: "toggleLayer", label: "Toggle layer (legacy)…", arg: "layer" },
  { value: "trigger", label: "Trigger custom animation…", arg: "manual" },
  { value: "resetStates", label: "Reset visual states" },
  { value: "resetLayout", label: "Reset layout to home" },
];

const COMMON = ["Control+KeyC", "Control+KeyV", "Control+KeyX", "Control+KeyZ", "Control+KeyS", "Alt+F4", "Alt+Tab", "Control+KeyA", "Control+KeyW", "Control+KeyT", "Control+Shift+Escape"];

function argOptions(kind: string | undefined, preset: Preset, presets: { id: string; name: string }[]) {
  switch (kind) {
    case "preset": return presets.map((p) => ({ value: p.id, label: p.name }));
    case "artSet": return preset.artSets.map((a) => ({ value: a.id, label: a.name }));
    case "view": return preset.views.map((v) => ({ value: v.id, label: v.name }));
    case "hand": return preset.hands.map((h) => ({ value: h.id, label: h.name }));
    case "handAnchor": return preset.hands.flatMap((h) => h.anchors.map((a) => ({ value: `${h.id}/${a.id}`, label: `${h.name} → ${a.name}` })));
    case "element": return componentOptions(preset.components);
    case "layer": return componentOptions(preset.components); // legacy action, same targets
    case "manual": return preset.mappings.filter((m) => m.trigger.type === "manual" || m.behavior === "oneshot").map((m) => ({ value: m.id, label: m.name }));
    default: return [];
  }
}

export function warnings(h: Hotkey, all: Hotkey[]): string[] {
  const out: string[] = [];
  const sig = (x: Hotkey) => [...x.keys].sort().join("+");
  if (!h.keys.length) out.push("No keys set");
  if (all.some((o) => o.id !== h.id && o.enabled && o.keys.length && sig(o) === sig(h))) out.push("Conflicts with another hotkey");
  if (h.keys.length === 1 && !/^F\d+$/.test(h.keys[0])) out.push("A single key will fire while you type or play — add Ctrl/Shift/Alt");
  if (COMMON.includes(h.keys.join("+"))) out.push("This is a common shortcut in other apps");
  return out;
}

export function HotkeysPage() {
  const { settings, preset, presets, patchSettings } = useStore();
  if (!settings || !preset) return null;
  const hk = settings.hotkeys;
  const save = (list: Hotkey[]) => patchSettings({ hotkeys: list });
  const upd = (id: string, patch: Partial<Hotkey>) => save(hk.map((h) => (h.id === id ? { ...h, ...patch } : h)));

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Hotkeys</h1>
          <p className="sub">Global hotkeys work while any app is focused — games, drawing apps, browsers.</p>
        </div>
        <button className="btn primary" onClick={() => save([...hk, { id: uid(), keys: [], action: "toggleOverlay", arg: null, enabled: true }])}><Plus size={16} /> Add hotkey</button>
      </div>
      <div className="banner info"><Info size={16} /> HandStage listens for hotkeys without stealing them, so the keys still reach your game. Choose combinations you don't use elsewhere (Ctrl+Shift+F-keys are a safe bet).</div>

      <Card>
        <div className="hk-table">
          <div className="hk-row head"><span>On</span><span>Keys</span><span>Action</span><span>Target</span><span /></div>
          {hk.map((h) => {
            const a = ACTIONS.find((x) => x.value === h.action);
            const opts = argOptions(a?.arg, preset, presets);
            const w = warnings(h, hk);
            return (
              <div key={h.id} className="hk-block">
                <div className="hk-row">
                  <Toggle checked={h.enabled} onChange={(v) => upd(h.id, { enabled: v })} />
                  <KeyCapture mode="hotkey" value={h.keys} onChange={(keys) => upd(h.id, { keys })} placeholder="Click, then press keys" />
                  <select value={h.action} onChange={(e) => upd(h.id, { action: e.target.value, arg: null })}>
                    {ACTIONS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                  </select>
                  {a?.arg ? (
                    <select value={h.arg ?? ""} onChange={(e) => upd(h.id, { arg: e.target.value || null })}>
                      <option value="">Choose…</option>
                      {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  ) : <span className="hint">—</span>}
                  <button className="icon-btn small" title="Remove" onClick={() => save(hk.filter((x) => x.id !== h.id))}><Trash2 size={14} /></button>
                </div>
                {w.length > 0 && h.enabled && <div className="hk-warn"><AlertTriangle size={13} /> {w.join(" · ")}</div>}
                {a?.arg && !h.arg && <div className="hk-warn"><AlertTriangle size={13} /> Choose a target for this action</div>}
              </div>
            );
          })}
          {hk.length === 0 && <p className="hint">No hotkeys. Add one to control HandStage while live.</p>}
        </div>
      </Card>
      <Card title="Cheat sheet">
        <div className="cheats">
          {hk.filter((h) => h.enabled && h.keys.length).map((h) => (
            <div key={h.id} className="cheat"><kbd>{comboLabel(h.keys)}</kbd><span>{ACTIONS.find((a) => a.value === h.action)?.label}</span></div>
          ))}
        </div>
      </Card>
    </div>
  );
}
