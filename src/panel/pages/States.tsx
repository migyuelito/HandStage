import { useEffect, useState } from "react";
import { Pin, PinOff, Plus, Copy, Eye, EyeOff, Pencil, Zap } from "lucide-react";
import type { Renderer } from "../../shared/renderer";
import { defaultMapping, uid } from "../../shared/schema";
import type { Mapping, Preset } from "../../shared/types";
import { AssetPicker } from "../components/AssetPicker";
import { Card, Empty, NumberInput, Toggle } from "../components/ui";
import { Preview } from "../components/Preview";
import { useStore } from "../store";
import { triggerLabel } from "./Mapping";

/**
 * Visual art-state board: every element → layer → its idle art and every state
 * (mapping) that can change it. Pin states to preview them with no input at all.
 */
export function StatesPage() {
  const { preset, editPreset, setPage, action } = useStore();
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [pinned, setPinned] = useState<Set<string>>(new Set());
  const [live, setLive] = useState(false);

  // Pins live only in this preview's engine, so nothing shows in OBS.
  useEffect(() => {
    if (!renderer) return;
    renderer.engine.pinned = new Set(pinned);
    renderer.request();
  }, [renderer, pinned, preset]);

  if (!preset) return null;
  const togglePin = (id: string) => setPinned((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const upd = (id: string, fn: (m: Mapping) => void) => editPreset((p) => { const m = p.mappings.find((x) => x.id === id); if (m) fn(m); });

  const addState = (elementId: string, layerId: string, from?: Mapping) => {
    const m = from
      ? { ...structuredClone(from), id: uid(), name: `${from.name} (alt)` }
      : defaultMapping({ name: "New pose", elementId, layerId, trigger: { type: "manual" }, behavior: "toggle", priority: 30 });
    editPreset((p) => { p.mappings.push(m); }, { immediate: true });
    setPinned(new Set([m.id]));
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Art States</h1>
          <p className="sub">Every element, layer and state in one place. Click art to swap it, pin states to preview them without pressing anything. Add a pose to create an alternate hand / mouse / keyboard look you can switch with a hotkey.</p>
        </div>
      </div>

      <div className="states-layout">
        <div className="col states-preview">
          <Card title="Preview" actions={<>
            <Toggle label="Real input" checked={live} onChange={setLive} />
            <button className="btn small" disabled={!pinned.size} onClick={() => setPinned(new Set())}><PinOff size={14} /> Unpin all</button>
          </>}>
            <Preview live={live} className="states-canvas" onRenderer={setRenderer} />
            <p className="hint">{pinned.size ? `${pinned.size} state(s) pinned. Pins only affect this preview, never OBS.` : "Pin a state (📌) to see it here."}</p>
          </Card>
        </div>

        <div className="col">
          {preset.elements.length === 0 && <Card><Empty title="No elements yet">Add elements and layers in the Layout Editor first.</Empty></Card>}
          {preset.elements.map((el) => (
            <Card key={el.id} title={el.name} actions={
              <button className={`icon-btn small ${el.visible ? "" : "on"}`} title={el.visible ? "Hide element" : "Show element"} onClick={() => action("toggleElement", el.id)}>{el.visible ? <Eye size={15} /> : <EyeOff size={15} />}</button>
            }>
              {el.layers.length === 0 && <span className="hint">No layers.</span>}
              {[...el.layers].reverse().map((ly) => {
                const states = preset.mappings.filter((m) => m.elementId === el.id && m.layerId === ly.id);
                return (
                  <div key={ly.id} className={`state-layer ${ly.visible ? "" : "hidden-layer"}`}>
                    <div className="state-layer-head">
                      <button className="icon-btn small" title={ly.visible ? "Hide layer" : "Show layer"} onClick={() => action("toggleLayer", `${el.id}/${ly.id}`)}>{ly.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
                      <strong>{ly.name}</strong>
                      <span className="hint">{states.length} state{states.length === 1 ? "" : "s"}</span>
                      <button className="btn small ghost" onClick={() => addState(el.id, ly.id)}><Plus size={13} /> Pose</button>
                    </div>
                    <div className="state-row">
                      <div className="state-card idle">
                        <span className="state-label">Idle</span>
                        <AssetPicker value={ly.assetId} noneLabel="Empty"
                          onChange={(id) => editPreset((p) => { p.elements.find((e) => e.id === el.id)!.layers.find((l) => l.id === ly.id)!.assetId = id; })} />
                      </div>
                      {states.map((m) => (
                        <StateCard key={m.id} m={m} preset={preset} pinned={pinned.has(m.id)}
                          onPin={() => togglePin(m.id)}
                          onUpd={(fn) => upd(m.id, fn)}
                          onDup={() => addState(el.id, ly.id, m)}
                          onEdit={() => { useStore.setState({ focusMapping: m.id }); setPage("mapping"); }}
                          onFire={() => action("trigger", m.id)} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}

function StateCard({ m, preset, pinned, onPin, onUpd, onDup, onEdit, onFire }: {
  m: Mapping; preset: Preset; pinned: boolean; onPin: () => void; onUpd: (fn: (m: Mapping) => void) => void;
  onDup: () => void; onEdit: () => void; onFire: () => void;
}) {
  const manual = m.trigger.type === "manual";
  return (
    <div className={`state-card ${pinned ? "pinned" : ""} ${m.enabled ? "" : "off"}`}>
      <div className="row gap">
        <input className="state-name grow" value={m.name} onChange={(e) => onUpd((x) => { x.name = e.target.value; })} />
        <button className={`icon-btn small ${pinned ? "on" : ""}`} title="Pin in preview" onClick={onPin}><Pin size={14} /></button>
      </div>
      <span className="state-trigger">{triggerLabel(m.trigger, preset)}</span>
      {m.mode === "replace" && m.keepImage
        ? <span className="hint">Moves current art</span>
        : <AssetPicker value={m.assetId} noneLabel={m.mode === "replace" ? "Hide layer" : "None"} onChange={(id) => onUpd((x) => { x.assetId = id; })} />}
      <div className="row gap">
        <span className="tag">{m.mode}</span>
        <span className="tag">{m.behavior}</span>
        <span className="hint">P</span>
        <NumberInput value={m.priority} width={64} onChange={(v) => onUpd((x) => { x.priority = Math.round(v); })} />
      </div>
      <div className="row tight">
        <Toggle checked={m.enabled} onChange={(v) => onUpd((x) => { x.enabled = v; })} />
        <span className="grow" />
        {manual && <button className="icon-btn small" title="Trigger live (OBS)" onClick={onFire}><Zap size={14} /></button>}
        <button className="icon-btn small" title="Duplicate as alternate" onClick={onDup}><Copy size={14} /></button>
        <button className="icon-btn small" title="Edit all options" onClick={onEdit}><Pencil size={14} /></button>
      </div>
    </div>
  );
}
