import { useEffect, useRef, useState } from "react";
import { Plus, Copy, Trash2, Play, Pause, Square, Diamond, Link } from "lucide-react";
import type { Renderer } from "../../shared/renderer";
import { addClip, deleteClip, duplicateClip, insertPose, restKeys, sampleTrack, setKey } from "../../shared/clips";
import { componentOptions, componentPath, indexRig } from "../../shared/rig";
import { defaultMapping } from "../../shared/schema";
import type { Clip, ClipKey } from "../../shared/types";
import { AssetPicker } from "../components/AssetPicker";
import { Card, ConfirmButton, Empty, Field, NumberInput, Select, Toggle } from "../components/ui";
import { Preview } from "../components/Preview";
import { useStore } from "../store";
import { Split } from "../workspace";
import { flipY } from "../../shared/canvasCoords";

/** Keyframe animation editor: clips with part tracks, a timeline, preview and assignment. */
export function AnimationEditor() {
  const { preset, editPreset, setPage } = useStore();
  const [selClip, setSelClip] = useState<string | null>(null);
  const [selKey, setSelKey] = useState<{ track: number; key: number } | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const playStart = useRef(0);
  const clip = preset?.clips.find((c) => c.id === selClip) ?? preset?.clips[0] ?? null;

  // drive the preview: playing = live time, paused = frozen at the playhead
  useEffect(() => {
    if (!renderer) return;
    if (!clip) { renderer.engine.previewClip = null; renderer.request(); return; }
    if (playing) {
      playStart.current = performance.now() - playhead;
      renderer.engine.previewClip = { clipId: clip.id, start: playStart.current, at: null };
      renderer.request();
      const t = window.setInterval(() => {
        const el = performance.now() - playStart.current;
        setPlayhead(clip.loop ? el % clip.durationMs : Math.min(el, clip.durationMs));
        if (!clip.loop && el >= clip.durationMs) setPlaying(false);
      }, 33);
      return () => clearInterval(t);
    }
    renderer.engine.previewClip = { clipId: clip.id, start: 0, at: playhead };
    renderer.request();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderer, clip?.id, playing, playing ? 0 : playhead, preset]);
  useEffect(() => () => { if (renderer) renderer.engine.previewClip = null; }, [renderer]);

  if (!preset) return null;
  const idx = indexRig(preset.components);
  const upd = (fn: (c: Clip) => void) => clip && editPreset((p) => { fn(p.clips.find((c) => c.id === clip.id)!); });
  const key = clip && selKey ? clip.tracks[selKey.track]?.keys[selKey.key] : undefined;
  const updKey = (fn: (k: ClipKey) => void) => selKey && upd((c) => { fn(c.tracks[selKey.track].keys[selKey.key]); c.tracks[selKey.track].keys.sort((a, b) => a.t - b.t); });
  const usedBy = clip ? preset.mappings.filter((m) => m.clipId === clip.id).length : 0;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Animation Editor</h1>
          <p className="sub">Keyframe animations for any parts — fingers, hands, keys, the mouse, whole groups. Motion is added on top of everything else, so animations coexist with mappings, poses, routing and each other. Assign them to keys, combos, mouse, hand routing or hotkeys.</p>
        </div>
      </div>
      <Split id="anim-editor" fill panes={[{ size: 320, min: 240, max: 760 }, { min: 400 }]}>
        <Card title="Animations" actions={<button className="btn small" onClick={() => { let id = ""; editPreset((p) => { id = addClip(p, `Animation ${p.clips.length + 1}`).id; }, { immediate: true }); setSelClip(id); setSelKey(null); setPlayhead(0); }}><Plus size={14} /> New</button>}>
          {preset.clips.length === 0 && <Empty title="No animations yet">Create one, add parts as tracks, then add keyframes on the timeline.</Empty>}
          <div className="pose-list">
            {preset.clips.map((c) => (
              <button key={c.id} className={`clip-row ${c.id === clip?.id ? "sel" : ""}`} onClick={() => { setSelClip(c.id); setSelKey(null); setPlayhead(0); setPlaying(false); }}>
                <strong>{c.name}</strong>
                <span className="hint">{(c.durationMs / 1000).toFixed(2)} s{c.loop ? " · loop" : ""}{c.idle ? " · idle" : ""}{c.blend === "override" ? " · override" : ""} · {c.tracks.length} part{c.tracks.length === 1 ? "" : "s"}</span>
              </button>
            ))}
          </div>
          {clip && (
            <div className="editor-section">
              <input className="title-input" value={clip.name} onChange={(e) => upd((c) => { c.name = e.target.value; })} />
              <div className="grid2">
                <Field label="Duration"><NumberInput value={clip.durationMs} min={16} max={600000} suffix="ms" onChange={(v) => upd((c) => { c.durationMs = Math.round(v); })} /></Field>
                <Field label="Priority" hint="For override blending"><NumberInput value={clip.priority} onChange={(v) => upd((c) => { c.priority = Math.round(v); })} /></Field>
              </div>
              <Toggle label="Loop" checked={clip.loop} onChange={(v) => upd((c) => { c.loop = v; })} />
              <Toggle label="Idle animation" hint="Plays all the time (breathing, bobbing, blinking)" checked={clip.idle} onChange={(v) => upd((c) => { c.idle = v; if (v) c.loop = true; })} />
              <Field label="Blending">
                <Select value={clip.blend} onChange={(v) => upd((c) => { c.blend = v; })} options={[{ value: "add", label: "Add on top (coexists with everything)" }, { value: "override", label: "Override (highest priority override wins per part)" }]} />
              </Field>
              <div className="row gap wrap">
                <button className="btn small primary" title="Create a mapping that plays this animation, then open it" onClick={() => {
                  const m = defaultMapping({ name: clip.name, clipId: clip.id, behavior: "oneshot", duration: 0, transitionMs: 80, trigger: { type: "manual" } });
                  editPreset((p) => { p.mappings.push(m); }, { immediate: true });
                  useStore.setState({ focusMapping: m.id });
                  setPage("mapping");
                }}><Link size={14} /> Assign to input…</button>
                <button className="btn small" onClick={() => { let id = ""; editPreset((p) => { id = duplicateClip(p, clip.id)?.id ?? ""; }); if (id) setSelClip(id); }}><Copy size={14} /> Duplicate</button>
                <ConfirmButton className="btn small danger" confirmText={usedBy ? `+${usedBy} mapping(s)?` : "Delete?"} onConfirm={() => { editPreset((p) => { deleteClip(p, clip.id); }); setSelClip(null); }}><Trash2 size={14} /></ConfirmButton>
              </div>
              <span className="hint">{usedBy ? `Played by ${usedBy} mapping(s).` : clip.idle ? "Plays automatically (idle)." : "Not assigned to any input yet."}</span>
            </div>
          )}
        </Card>

        <div className="col">
          <Card title="Preview" actions={clip && <>
            <button className="icon-btn small" title={playing ? "Pause" : "Play"} onClick={() => setPlaying((p) => !p)}>{playing ? <Pause size={15} /> : <Play size={15} />}</button>
            <button className="icon-btn small" title="Stop" onClick={() => { setPlaying(false); setPlayhead(0); }}><Square size={14} /></button>
            <span className="hint mono">{(playhead / 1000).toFixed(2)} s</span>
          </>}>
            <Preview live={false} className="anim-editor-preview" onRenderer={setRenderer} />
          </Card>

          {clip && (
            <Card title="Timeline" actions={<>
              <select value="" onChange={(e) => { const id = e.target.value; if (id) upd((c) => { setKey(c, id, { t: 0 }); }); }}>
                <option value="">+ Add part track…</option>
                {componentOptions(preset.components).filter((o) => !clip.tracks.some((t) => t.componentId === o.value)).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              {preset.poses.length > 0 && (
                <select value="" title="Bake a saved pose into keys at the playhead (pose sequences)" onChange={(e) => { const id = e.target.value; if (id) upd((c) => { insertPose(preset, c, id, playhead); }); }}>
                  <option value="">+ Insert pose at playhead…</option>
                  {preset.poses.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
              <button className="btn small ghost" title="Add a rest key (no motion) for every part at the playhead" disabled={!clip.tracks.length} onClick={() => upd((c) => restKeys(c, playhead))}>Rest keys</button>
            </>}>
              <div className="timeline">
                <div className="tl-ruler" onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPlaying(false); setPlayhead(Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * clip.durationMs)); }}>
                  {Array.from({ length: 11 }, (_, i) => <span key={i} style={{ left: `${i * 10}%` }}>{((clip.durationMs * i) / 10000).toFixed(1)}</span>)}
                  <i className="tl-head" style={{ left: `${(playhead / clip.durationMs) * 100}%` }} />
                </div>
                {clip.tracks.length === 0 && <Empty title="No part tracks yet">Add a part (or insert a pose) to start animating.</Empty>}
                {clip.tracks.map((tr, ti) => (
                  <div key={tr.componentId} className="tl-track">
                    <span className="tl-name" title={idx.byId.has(tr.componentId) ? componentPath(idx, tr.componentId) : "Missing part"}>{idx.byId.get(tr.componentId)?.name ?? "Missing part!"}</span>
                    <div className="tl-lane" title="Click to add a key at this time"
                      onPointerDown={(e) => {
                        if ((e.target as HTMLElement).closest(".tl-key")) return;
                        const r = e.currentTarget.getBoundingClientRect();
                        const t = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * clip.durationMs);
                        setPlaying(false); setPlayhead(t);
                        upd((c) => { setKey(c, tr.componentId, { t }); });
                        setSelKey({ track: ti, key: tr.keys.filter((k) => k.t < t).length });
                      }}>
                      {tr.keys.map((k, ki) => (
                        <button key={ki} className={`tl-key ${selKey?.track === ti && selKey.key === ki ? "sel" : ""}`} style={{ left: `${(k.t / clip.durationMs) * 100}%` }}
                          title={`${(k.t / 1000).toFixed(2)} s`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setSelKey({ track: ti, key: ki }); setPlaying(false); setPlayhead(k.t);
                            const lane = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
                            const move = (ev: PointerEvent) => {
                              const t = Math.round(Math.max(0, Math.min(1, (ev.clientX - lane.left) / lane.width)) * clip.durationMs);
                              upd((c) => { c.tracks[ti].keys[ki].t = t; });
                              setPlayhead(t);
                            };
                            const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); upd((c) => { c.tracks[ti].keys.sort((a, b) => a.t - b.t); }); };
                            window.addEventListener("pointermove", move);
                            window.addEventListener("pointerup", up);
                          }}><Diamond size={12} /></button>
                      ))}
                      <i className="tl-head" style={{ left: `${(playhead / clip.durationMs) * 100}%` }} />
                    </div>
                    <button className="icon-btn small" title="Remove track" onClick={() => { upd((c) => { c.tracks.splice(ti, 1); }); setSelKey(null); }}><Trash2 size={13} /></button>
                  </div>
                ))}
              </div>

              {key && selKey && (
                <div className="editor-section">
                  <h4><Diamond size={13} /> Key on {idx.byId.get(clip.tracks[selKey.track].componentId)?.name} <span className="hint">— motion added to the part at this time</span></h4>
                  <div className="grid4">
                    <Field label="Time"><NumberInput value={key.t} min={0} max={clip.durationMs} suffix="ms" onChange={(v) => updKey((k) => { k.t = Math.round(v); })} /></Field>
                    <Field label="Move X"><NumberInput value={+key.dx.toFixed(2)} onChange={(v) => updKey((k) => { k.dx = v; })} /></Field>
                    <Field label="Move Y" hint="+ up"><NumberInput value={flipY(+key.dy.toFixed(2))} onChange={(v) => updKey((k) => { k.dy = flipY(v); })} /></Field>
                    <Field label="Rotate"><NumberInput value={+key.rotation.toFixed(2)} suffix="°" onChange={(v) => updKey((k) => { k.rotation = v; })} /></Field>
                  </div>
                  <div className="grid4">
                    <Field label="Scale"><NumberInput value={+key.scale.toFixed(3)} step={0.05} min={0.01} onChange={(v) => updKey((k) => { k.scale = v; })} /></Field>
                    <Field label="Opacity"><NumberInput value={+key.opacity.toFixed(2)} step={0.05} min={0} max={1} onChange={(v) => updKey((k) => { k.opacity = v; })} /></Field>
                    <Field label="Ease in">
                      <Select value={key.easing} onChange={(v) => updKey((k) => { k.easing = v; })} options={[{ value: "ease-in-out", label: "Smooth" }, { value: "ease-out", label: "Smooth stop" }, { value: "linear", label: "Linear" }, { value: "overshoot", label: "Bouncy" }]} />
                    </Field>
                    <Field label="Image">
                      <Select value={key.assetId === undefined ? "keep" : key.assetId === null ? "hide" : "set"} onChange={(v) => updKey((k) => { if (v === "keep") delete k.assetId; else if (v === "hide") k.assetId = null; else k.assetId = k.assetId ?? ""; })}
                        options={[{ value: "keep", label: "No change" }, { value: "set", label: "Swap image" }, { value: "hide", label: "Hide part" }]} />
                    </Field>
                  </div>
                  {typeof key.assetId === "string" && <AssetPicker value={key.assetId || null} onChange={(id) => updKey((k) => { k.assetId = id ?? ""; })} noneLabel="Choose image" allowNone={false} />}
                  <div className="row gap">
                    <button className="btn small ghost" onClick={() => updKey((k) => { Object.assign(k, sampleTrack({ componentId: "", keys: [] }, 0)); })}>Reset to rest</button>
                    <span className="grow" />
                    <button className="btn small danger" onClick={() => { upd((c) => { c.tracks[selKey.track].keys.splice(selKey.key, 1); }); setSelKey(null); }}><Trash2 size={13} /> Delete key</button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      </Split>
    </div>
  );
}
