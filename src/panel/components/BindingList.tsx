import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { pressBinding } from "../../shared/devices";
import { priorityTies } from "../../shared/engine";
import { keyLabel } from "../../shared/keys";
import { uid } from "../../shared/schema";
import type { Component, Mapping, Preset } from "../../shared/types";
import { MappingEditor, triggerLabel } from "../pages/Mapping";
import { useStore } from "../store";
import { ConfirmButton, Modal, Toggle } from "./ui";

type Set = (fn: (c: Component) => void) => void;

/** What a binding (or a one-part mapping) does, in a few words. */
export function effectLabel(b: Mapping, p: Preset): string {
  if (b.clipId) return `plays “${p.clips.find((c) => c.id === b.clipId)?.name ?? "?"}”`;
  if (b.poseId) return `pose “${p.poses.find((x) => x.id === b.poseId)?.name ?? "?"}”`;
  const motion = [b.offsetX || b.offsetY ? "moves" : "", b.rotate ? "tilts" : "", b.scale !== 1 ? "scales" : ""].filter(Boolean).join(", ");
  if (b.mode === "overlay") return "shows an overlay";
  if (b.mode === "additive") return motion ? `adds motion (${motion})` : "adds no motion yet";
  if (b.keepImage) return motion || "no visible change yet";
  return b.assetId ? `swaps art${motion ? `, ${motion}` : ""}` : "hides the part";
}

const BEHAVIOR: Record<Mapping["behavior"], string> = { hold: "", oneshot: " · plays once", toggle: " · toggle" };

/** Rig Editor: the part's own bindings (any number), plus everything else that changes it. */
export function BindingList({ c, preset, set }: { c: Component; preset: Preset; set: Set }) {
  const [edit, setEdit] = useState<string | null>(null);
  const setPage = useStore((s) => s.setPage);
  const editing = c.bindings.find((b) => b.id === edit);
  const ub = (id: string, fn: (b: Mapping, part: Component) => void) => set((x) => { const b = x.bindings.find((y) => y.id === id); if (b) fn(b, x); });
  const add = () => {
    const id = uid();
    set((x) => { x.bindings.push({ ...pressBinding({ type: "key", key: "KeyA" })[0], id, name: `Binding ${x.bindings.length + 1}`, componentId: x.id }); });
    setEdit(id);
  };
  const label = (b: Mapping) => (b.name && !/^(Press|Binding \d+)$/.test(b.name) ? `${b.name}: ` : "") + triggerLabel(b.trigger, preset);
  const goMapping = (id: string) => { useStore.setState({ focusMapping: id }); setPage("mapping"); };

  // everything else that changes this part
  const direct = preset.mappings.filter((m) => !m.poseId && !m.clipId && m.componentId === c.id);
  const viaPose = preset.mappings.filter((m) => m.poseId && preset.poses.find((x) => x.id === m.poseId)?.entries.some((e) => e.componentId === c.id));
  const viaClip = preset.mappings.filter((m) => m.clipId && preset.clips.find((x) => x.id === m.clipId)?.tracks.some((t) => t.componentId === c.id));
  const idle = preset.clips.filter((x) => x.idle && x.tracks.some((t) => t.componentId === c.id));
  const hands = preset.hands.filter((h) => h.componentId === c.id);
  const others = [...direct, ...viaPose, ...viaClip];
  const ties = priorityTies(c, preset);

  return (
    <>
      <div className="layers-head">
        <h4>Device bindings <span className="hint">(this part's own reactions)</span></h4>
        <button className="btn small" onClick={add}><Plus size={13} /> Binding</button>
      </div>
      {c.bindings.length === 0 && <p className="hint">None yet. A binding makes this part react to an input by itself (a key, a mouse button, the wheel, the pen, a key group, any key…) with its own art, movement, pose or animation. Add as many as you like.</p>}
      <div className="binding-list">
        {c.bindings.map((b) => (
          <div key={b.id} className={`binding-row ${b.enabled ? "" : "off"}`}>
            <Toggle checked={b.enabled} onChange={(v) => ub(b.id, (x) => { x.enabled = v; })} />
            <button className="binding-main" title="Edit this binding" onClick={() => setEdit(b.id)}>
              <span className="binding-trigger">{label(b)}</span>
              <span className="hint">{effectLabel(b, preset)}{BEHAVIOR[b.behavior]} · priority {b.priority}</span>
            </button>
            <button className="icon-btn small" title="Edit" onClick={() => setEdit(b.id)}><Pencil size={13} /></button>
            <ConfirmButton className="icon-btn small" confirmText="?" onConfirm={() => set((x) => { x.bindings = x.bindings.filter((y) => y.id !== b.id); })}><Trash2 size={13} /></ConfirmButton>
          </div>
        ))}
      </div>
      {ties.map((g) => (
        <div key={g[0].id} className="banner info small">Same priority ({g[0].priority}): {g.map((m) => (c.bindings.includes(m) ? label(m) : `mapping “${m.name}”`)).join(", ")}. While several are active, the newest input wins; give one a higher priority to make it always win.</div>
      ))}
      {(others.length > 0 || idle.length > 0 || hands.length > 0 || c.follow.enabled) && (
        <p className="hint">
          Also changes this part:{" "}
          {others.map((m, i) => (
            <span key={m.id}>{i > 0 && ", "}<button className="link-btn" title="Open in Input Mapping" onClick={() => goMapping(m.id)}>{m.name}</button>{m.poseId ? " (pose)" : m.clipId ? " (animation)" : ""}</span>
          ))}
          {[
            ...idle.map((x) => `idle animation “${x.name}”`),
            ...hands.map((h) => `hand routing (“${h.name}”)`),
            ...(c.follow.enabled ? [c.follow.source === "pen" ? "follows the pen" : "follows the cursor"] : []),
          ].map((t, i) => <span key={t}>{others.length || i > 0 ? ", " : ""}{t}</span>)}
          .
        </p>
      )}
      {editing && (
        <Modal wide title={`Binding on “${c.name}”`} onClose={() => setEdit(null)}>
          <MappingEditor m={editing} preset={preset} ownPart={c.name}
            update={(fn) => ub(editing.id, (b, part) => {
              // a key legend that showed the old key follows the new one
              const before = b.trigger.type === "key" ? keyLabel(b.trigger.key) : null;
              fn(b);
              if (before && part.label?.text === before && b.trigger.type === "key") part.label.text = keyLabel(b.trigger.key);
            })}
            onDuplicate={() => { const id = uid(); set((x) => { const b = x.bindings.find((y) => y.id === editing.id); if (b) x.bindings.push({ ...structuredClone(b), id, name: `${b.name} copy` }); }); setEdit(id); }}
            onDelete={() => { set((x) => { x.bindings = x.bindings.filter((y) => y.id !== editing.id); }); setEdit(null); }} />
        </Modal>
      )}
    </>
  );
}
