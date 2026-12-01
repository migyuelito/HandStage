import { useState } from "react";
import { Plus, Copy, Trash2, Eye } from "lucide-react";
import { addView, deleteView, duplicateView, viewRig } from "../../shared/views";
import type { ViewKind } from "../../shared/types";
import { useStore } from "../store";
import { Card, ConfirmButton, NumberInput, Select } from "./ui";

const KINDS: { value: ViewKind; label: string }[] = [
  { value: "top", label: "Top-down" },
  { value: "front", label: "Front-facing" },
  { value: "custom", label: "Custom" },
];

/** Chips to switch views live (Dashboard, top of editors). */
export function ViewSwitcher() {
  const { preset, switchView } = useStore();
  if (!preset) return null;
  return (
    <div className="chip-toggles">
      {preset.views.map((v) => (
        <button key={v.id} className={`chip-toggle ${v.id === preset.activeViewId ? "on" : ""}`} onClick={() => v.id !== preset.activeViewId && switchView(v.id)}
          title={`${KINDS.find((k) => k.value === v.kind)?.label} view`}>{v.name}</button>
      ))}
    </div>
  );
}

/**
 * View manager: every view is an independent rig (own parts, art, positions,
 * mappings, canvas). The editors always edit the live view; switch to edit another.
 */
export function ViewManager() {
  const { preset, editPreset, switchView, toast } = useStore();
  const [kind, setKind] = useState<ViewKind>("front");
  if (!preset) return null;
  const active = preset.views.find((v) => v.id === preset.activeViewId)!;
  const parts = (id: string) => viewRig(preset, id)?.components.length ?? 0;

  return (
    <Card title={<><Eye size={16} /> Views <span className="hint">— each view is its own rig; editing always applies to the live view</span></>} className="view-manager">
      <div className="view-row">
        {preset.views.map((v) => (
          <button key={v.id} className={`view-chip ${v.id === preset.activeViewId ? "on" : ""}`} onClick={() => v.id !== preset.activeViewId && switchView(v.id)}>
            <strong>{v.name}</strong>
            <span className="hint">{KINDS.find((k) => k.value === v.kind)?.label} · {parts(v.id)} parts{v.id === preset.activeViewId ? " · live" : ""}</span>
          </button>
        ))}
      </div>
      <div className="row gap wrap">
        <input className="view-name" value={active.name} title="Rename the live view"
          onChange={(e) => editPreset((p) => { p.views.find((v) => v.id === active.id)!.name = e.target.value; })} />
        <Select value={active.kind} onChange={(k) => editPreset((p) => { p.views.find((v) => v.id === active.id)!.kind = k; })} options={KINDS} />
        <span className="grow" />
        <Select value={kind} onChange={setKind} options={KINDS} />
        <button className="btn small" onClick={() => {
          editPreset((p) => { addView(p, `${KINDS.find((k) => k.value === kind)!.label} view`, kind); }, { immediate: true });
          toast("Empty view created. Switch to it to build its rig.", "success");
        }}><Plus size={14} /> New view</button>
        <button className="btn small" title="Copy the live view's whole rig into a new view (a starting point to re-draw for another angle)" onClick={() => {
          editPreset((p) => { duplicateView(p, active.id); }, { immediate: true });
          toast("View duplicated", "success");
        }}><Copy size={14} /> Duplicate</button>
      </div>
      <div className="row gap wrap">
        <span className="field-label">Switching</span>
        <Select value={preset.viewTransition.type} onChange={(t) => editPreset((p) => { p.viewTransition.type = t; })}
          options={[{ value: "cut", label: "Instant cut" }, { value: "fade", label: "Cross-fade" }]} />
        {preset.viewTransition.type === "fade" && <NumberInput value={preset.viewTransition.ms} min={0} max={5000} suffix="ms" width={110} onChange={(v) => editPreset((p) => { p.viewTransition.ms = v; })} />}
        <span className="grow" />
        {preset.views.filter((v) => v.id !== active.id).map((v) => (
          <ConfirmButton key={v.id} className="btn small danger" confirmText={`Delete “${v.name}”?`} onConfirm={() => editPreset((p) => { deleteView(p, v.id); }, { immediate: true })}>
            <Trash2 size={13} /> {v.name}
          </ConfirmButton>
        ))}
      </div>
      <p className="hint">Hotkeys: “Next view” / “Switch to view…”. Held keys carry over when you switch, and OBS updates without a refresh.</p>
    </Card>
  );
}
