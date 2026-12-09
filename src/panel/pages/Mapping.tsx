import { useEffect, useMemo, useState } from "react";
import { Plus, Copy, Trash2, Search, AlertTriangle, Code2, Users, Zap, Folder, FolderOpen, FolderPlus, ChevronRight, ChevronDown, Pencil } from "lucide-react";
import type { Renderer } from "../../shared/renderer";
import { comboLabel, GROUP_TEMPLATES, keyLabel } from "../../shared/keys";
import { defaultMapping, mappingProblems, normalizePreset, uid } from "../../shared/schema";
import type { KeyGroup, Mapping, MappingFolder, Preset, Trigger } from "../../shared/types";
import { deleteFolder, folderOf, moveFolder } from "../../shared/folders";
import { AssetPicker } from "../components/AssetPicker";
import { PEN_BUTTON_OPTIONS, PenStateFields, penButtonLabel } from "../components/DeviceTools";
import { Card, ConfirmButton, Empty, Field, KeyCapture, Modal, NumberInput, Select, Toggle } from "../components/ui";
import { Preview } from "../components/Preview";
import { VirtualKeyboard } from "../components/VirtualKeyboard";
import { useStore } from "../store";
import { componentOptions, componentPath, descendants, indexRig } from "../../shared/rig";
import { Split } from "../workspace";
import { flipY } from "../../shared/canvasCoords";

export function triggerLabel(t: Trigger, p: Preset): string {
  switch (t.type) {
    case "key": return keyLabel(t.key);
    case "combo": return t.keys.length ? comboLabel(t.keys) : "(empty combo)";
    case "group": return `Group: ${p.groups.find((g) => g.id === t.groupId)?.name ?? "?"}`;
    case "anyKey": return "Any key";
    case "mouse": return `${t.button[0].toUpperCase()}${t.button.slice(1)} mouse button`;
    case "wheel": return t.dir === "any" ? "Scroll (any direction)" : `Scroll ${t.dir}`;
    case "mouseAny": return "Any mouse button";
    case "mouseMove": return "Mouse moving";
    case "manual": return "Manual / hotkey";
    case "pen": return t.state === "near" ? "Pen near tablet" : t.state === "hover" ? "Pen hovering" : t.minPressure > 0 ? `Pen touching (≥ ${Math.round(t.minPressure * 100)} %)` : "Pen touching";
    case "penButton": return penButtonLabel(t.button);
    case "hand": { const h = p.hands.find((x) => x.id === t.handId); return `${h?.name ?? "Hand"} ${t.state === "at" ? "at" : "moving to"} ${h?.anchors.find((a) => a.id === t.anchorId)?.name ?? "?"}`; }
  }
}

const TRIGGER_TYPES: { value: Trigger["type"]; label: string }[] = [
  { value: "key", label: "Single key" },
  { value: "combo", label: "Key combination (all held)" },
  { value: "group", label: "Key group (any key in group)" },
  { value: "anyKey", label: "Any key" },
  { value: "mouse", label: "Mouse button" },
  { value: "mouseAny", label: "Any mouse button" },
  { value: "wheel", label: "Scroll wheel" },
  { value: "mouseMove", label: "Mouse movement" },
  { value: "pen", label: "Pen (near / hovering / touching)" },
  { value: "penButton", label: "Pen or tablet button" },
  { value: "manual", label: "Manual / hotkey / button" },
  { value: "hand", label: "Hand routing (moving to / at an anchor)" },
];

function defaultTrigger(type: Trigger["type"], p: Preset): Trigger {
  switch (type) {
    case "key": return { type, key: "Space" };
    case "combo": return { type, keys: [] };
    case "group": return { type, groupId: p.groups[0]?.id ?? "" };
    case "mouse": return { type, button: "left" };
    case "hand": return { type, handId: p.hands[0]?.id ?? "", anchorId: p.hands[0]?.anchors[1]?.id ?? p.hands[0]?.anchors[0]?.id ?? "", state: "moving" };
    case "wheel": return { type, dir: "down" };
    case "pen": return { type, state: "contact", minPressure: 0 };
    case "penButton": return { type, button: "barrel" };
    default: return { type } as Trigger;
  }
}

export function MappingPage() {
  const { preset, library, editPreset } = useStore();
  const [selId, setSelId] = useState<string | null>(useStore.getState().focusMapping);
  const [q, setQ] = useState("");
  const [elFilter, setElFilter] = useState("");
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [active, setActive] = useState<Set<string>>(new Set());
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<{ id: string; where: "before" | "after" | "inside" } | null>(null);

  useEffect(() => {
    if (!renderer) return;
    const t = window.setInterval(() => setActive(renderer.engine.activeMappingIds()), 100);
    return () => clearInterval(t);
  }, [renderer]);

  if (!preset) return null;
  const sel = preset.mappings.find((m) => m.id === selId) ?? null;
  const rigIdx = indexRig(preset.components);
  const inFilter = elFilter ? new Set([elFilter, ...descendants(rigIdx, elFilter)]) : null;
  const list = preset.mappings.filter(
    (m) => (!inFilter || inFilter.has(m.componentId)) && (!q || `${m.name} ${triggerLabel(m.trigger, preset)}`.toLowerCase().includes(q.toLowerCase())),
  );
  const update = (id: string, fn: (m: Mapping) => void) => editPreset((p) => { const m = p.mappings.find((x) => x.id === id); if (m) fn(m); });

  const filtering = !!q || !!elFilter;
  const folders = preset.mappingFolders;
  const shown = new Map<string | null, Mapping[]>(); // folder (null = unorganised) -> visible mappings
  for (const m of list) { const f = folderOf(preset, m.folderId); shown.set(f, [...(shown.get(f) ?? []), m]); }
  const count = (id: string): number => (shown.get(id)?.length ?? 0) + folders.filter((f) => f.parentId === id).reduce((n, f) => n + count(f.id), 0);
  const addFolder = (parentId: string | null) => {
    const f: MappingFolder = { id: uid(), name: "New folder", parentId, collapsed: false };
    editPreset((p) => { p.mappingFolders.push(f); if (parentId) p.mappingFolders.find((x) => x.id === parentId)!.collapsed = false; }, { immediate: true });
    setRenaming(f.id);
  };
  const updFolder = (id: string, fn: (f: MappingFolder) => void) => editPreset((p) => { const f = p.mappingFolders.find((x) => x.id === id); if (f) fn(f); });
  const dropOn = (e: React.DragEvent, target: string | null, where: "before" | "after" | "inside") => {
    e.preventDefault(); e.stopPropagation(); setDragOver(null);
    const mid = e.dataTransfer.getData("text/hs-mapping"), fid = e.dataTransfer.getData("text/hs-folder");
    if (mid) update(mid, (m) => { m.folderId = target && where === "inside" ? target : target ? preset.mappingFolders.find((f) => f.id === target)?.parentId ?? null : null; });
    else if (fid && fid !== target) editPreset((p) => { moveFolder(p, fid, target, where); });
  };
  /** Drop position on a folder header: top quarter = before, bottom quarter = after, else inside (mappings always go inside). */
  const whereOn = (e: React.DragEvent): "before" | "after" | "inside" => {
    if (!e.dataTransfer.types.includes("text/hs-folder")) return "inside";
    const r = e.currentTarget.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
    return y < 0.25 ? "before" : y > 0.75 ? "after" : "inside";
  };

  const mappingRow = (m: Mapping, depth: number) => {
    const problems = mappingProblems(m, preset, library);
    return (
      <button key={m.id} className={`map-row ${m.id === selId ? "sel" : ""} ${active.has(m.id) ? "live" : ""} ${m.enabled ? "" : "off"}`} style={{ marginLeft: depth * 18 }}
        draggable onDragStart={(e) => { e.dataTransfer.setData("text/hs-mapping", m.id); e.dataTransfer.effectAllowed = "move"; }}
        onClick={() => setSelId(m.id)}>
        <span className="map-trigger">{triggerLabel(m.trigger, preset)}</span>
        <span className="map-arrow">→</span>
        <span className="map-target">
          <strong>{m.name}</strong>
          <span className="hint">{m.clipId ? `Animation: ${preset.clips.find((x) => x.id === m.clipId)?.name ?? "?"}` : m.poseId ? `Pose: ${preset.poses.find((x) => x.id === m.poseId)?.name ?? "?"}` : rigIdx.byId.has(m.componentId) ? componentPath(rigIdx, m.componentId) : "?"} · {m.mode} · {m.behavior} · P{m.priority}</span>
        </span>
        {problems.length > 0 && <AlertTriangle size={15} className="warn-icon" />}
      </button>
    );
  };

  const folderNode = (f: MappingFolder, depth: number): React.ReactNode => {
    const n = count(f.id);
    if (filtering && n === 0) return null;
    const open = filtering || !f.collapsed;
    const d = dragOver?.id === f.id ? dragOver.where : null;
    return (
      <div key={f.id} className="map-folder">
        <div className={`map-folder-row ${d ? `drop-${d}` : ""}`} style={{ marginLeft: depth * 18 }}
          draggable={renaming !== f.id} onDragStart={(e) => { e.dataTransfer.setData("text/hs-folder", f.id); e.dataTransfer.effectAllowed = "move"; e.stopPropagation(); }}
          onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); const w = whereOn(e); if (d !== w) setDragOver({ id: f.id, where: w }); }}
          onDragLeave={() => setDragOver(null)}
          onDrop={(e) => dropOn(e, f.id, whereOn(e))}
          onClick={() => !filtering && updFolder(f.id, (x) => { x.collapsed = !x.collapsed; })}>
          {open ? <ChevronDown size={15} className="muted" /> : <ChevronRight size={15} className="muted" />}
          {open ? <FolderOpen size={16} className="folder-icon" /> : <Folder size={16} className="folder-icon" />}
          {renaming === f.id ? (
            <input className="grow" autoFocus defaultValue={f.name} onClick={(e) => e.stopPropagation()}
              onFocus={(e) => e.target.select()}
              onBlur={(e) => { const v = e.target.value.trim(); if (v) updFolder(f.id, (x) => { x.name = v; }); setRenaming(null); }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }} />
          ) : <strong className="grow folder-name" onDoubleClick={(e) => { e.stopPropagation(); setRenaming(f.id); }}>{f.name}</strong>}
          <span className="hint" title="Mappings inside (including subfolders)">{n}</span>
          <span className="folder-actions" onClick={(e) => e.stopPropagation()}>
            <button className="icon-btn small" title="New subfolder" onClick={() => addFolder(f.id)}><FolderPlus size={13} /></button>
            <button className="icon-btn small" title="Rename (or double-click the name)" onClick={() => setRenaming(f.id)}><Pencil size={13} /></button>
            <ConfirmButton className="icon-btn small" confirmText="Delete? Contents move up" onConfirm={() => editPreset((p) => { deleteFolder(p, f.id); })}><Trash2 size={13} /></ConfirmButton>
          </span>
        </div>
        {open && <>
          {folders.filter((c) => c.parentId === f.id).map((c) => folderNode(c, depth + 1))}
          {(shown.get(f.id) ?? []).map((m) => mappingRow(m, depth + 1))}
          {!filtering && count(f.id) === 0 && !folders.some((c) => c.parentId === f.id) && <div className="hint folder-empty" style={{ marginLeft: (depth + 1) * 18 }}>Empty — drag mappings here, or use “Folder” in the mapping editor.</div>}
        </>}
      </div>
    );
  };

  const add = () => {
    const target = elFilter || (preset.components.find((c) => c.assetId) ?? preset.components[0])?.id || "";
    const m = defaultMapping({ name: "New mapping", componentId: target, trigger: { type: "key", key: "Space" } });
    editPreset((p) => { p.mappings.push(m); }, { immediate: true });
    setSelId(m.id);
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Input Mapping</h1>
          <p className="sub">Connect inputs to artwork: “when this happens, show that on this layer”. Highest priority wins; overlays stack on top.</p>
        </div>
        <div className="row gap">
          <button className="btn" onClick={() => setGroupsOpen(true)}><Users size={16} /> Key groups ({preset.groups.length})</button>
          <button className="btn ghost" onClick={() => setJsonOpen(true)} title="Advanced: edit the preset as JSON"><Code2 size={16} /> Advanced</button>
          <button className="btn" onClick={() => addFolder(null)} title="Folders only organise this list: they never change how a mapping works (key groups are separate)"><FolderPlus size={16} /> New folder</button>
          <button className="btn primary" onClick={add} disabled={!preset.components.length}><Plus size={16} /> New mapping</button>
        </div>
      </div>
      {!preset.components.length && <div className="banner warn"><AlertTriangle size={16} /> Add a component in the Rig Editor first — mappings need a target.</div>}

      <Split id="map" fill panes={[{ min: 340 }, { size: 560, min: 400, max: 1400 }]}>
        <div className="col">
          <div className="toolbar">
            <span className="search"><Search size={15} /><input placeholder="Search mappings…" value={q} onChange={(e) => setQ(e.target.value)} /></span>
            <select value={elFilter} onChange={(e) => setElFilter(e.target.value)}>
              <option value="">All components</option>
              {componentOptions(preset.components).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div className="map-list">
            {list.length === 0 && folders.length === 0 && <Empty title={filtering ? "No matching mappings" : "No mappings yet"}>{filtering ? "Try another search or component." : "Create one with “New mapping”."}</Empty>}
            {folders.filter((f) => f.parentId === null).map((f) => folderNode(f, 0))}
            {folders.length > 0 && (
              <div className={`map-unorganised ${dragOver?.id === "__root" ? "drop-inside" : ""}`}
                onDragOver={(e) => { e.preventDefault(); if (dragOver?.id !== "__root") setDragOver({ id: "__root", where: "inside" }); }}
                onDragLeave={() => setDragOver(null)}
                onDrop={(e) => dropOn(e, null, "inside")}>
                Unorganised <span className="hint">{shown.get(null)?.length ?? 0} · drop here to take a mapping (or folder) out</span>
              </div>
            )}
            {(shown.get(null) ?? []).map((m) => mappingRow(m, 0))}
          </div>
        </div>

        <div className="col">
          <Card title="Test it" actions={<span className="hint">Press your real keys / mouse — active mappings glow.</span>}>
            <Preview className="map-preview" onRenderer={setRenderer} />
          </Card>
          {sel ? (
            <MappingEditor key={sel.id} m={sel} preset={preset} update={(fn) => update(sel.id, fn)}
              folderField={folders.length > 0 && (
                <Field label="Folder" hint="Organisation only">
                  <Select value={folderOf(preset, sel.folderId) ?? ""} onChange={(v) => update(sel.id, (x) => { x.folderId = v || null; })}
                    options={[{ value: "", label: "Unorganised" }, ...folderOptions(folders)]} />
                </Field>
              )}
              onDuplicate={() => { const c = { ...structuredClone(sel), id: uid(), name: sel.name + " copy" }; editPreset((p) => { p.mappings.splice(p.mappings.indexOf(p.mappings.find((x) => x.id === sel.id)!) + 1, 0, c); }); setSelId(c.id); }}
              onDelete={() => { editPreset((p) => { p.mappings = p.mappings.filter((x) => x.id !== sel.id); }); setSelId(null); }}
              onTest={() => renderer?.input({ type: "trigger", id: sel.id })}
            />
          ) : (
            <Card><Empty title="Select a mapping to edit it" /></Card>
          )}
        </div>
      </Split>
      {groupsOpen && <GroupsModal onClose={() => setGroupsOpen(false)} />}
      {jsonOpen && <JsonModal onClose={() => setJsonOpen(false)} />}
    </div>
  );
}

/** Edits one mapping. `ownPart` (part bindings): the target is fixed to that part. */
export function MappingEditor({ m, preset, update, onDuplicate, onDelete, onTest, ownPart, folderField }: { m: Mapping; preset: Preset; update: (fn: (m: Mapping) => void) => void; onDuplicate: () => void; onDelete: () => void; onTest?: () => void; ownPart?: string; folderField?: React.ReactNode }) {
  const library = useStore((s) => s.library);
  const problems = mappingProblems(m, preset, library);
  const t = m.trigger;
  return (
    <Card title={<input className="title-input" value={m.name} onChange={(e) => update((x) => { x.name = e.target.value; })} />}
      actions={<>
        <Toggle checked={m.enabled} onChange={(v) => update((x) => { x.enabled = v; })} label="On" />
        {onTest && (m.trigger.type === "manual" || m.behavior === "oneshot") && <button className="btn small" onClick={onTest} title="Play in the test preview"><Zap size={14} /></button>}
        <button className="btn small" onClick={onDuplicate} title="Duplicate"><Copy size={14} /></button>
        <ConfirmButton className="btn small danger" onConfirm={onDelete} confirmText="Delete?"><Trash2 size={14} /></ConfirmButton>
      </>}>
      {problems.map((p, i) => <div key={i} className="banner warn small"><AlertTriangle size={14} /> {p}</div>)}
      {folderField}

      <div className="editor-section">
        <h4>When…</h4>
        <div className="grid2">
          <Field label="Trigger">
            <Select value={t.type} onChange={(type) => update((x) => { x.trigger = defaultTrigger(type, preset); })} options={TRIGGER_TYPES} />
          </Field>
          {t.type === "key" && <Field label="Key"><KeyCapture value={[t.key]} onChange={(k) => update((x) => { x.trigger = { type: "key", key: k[0] }; })} /></Field>}
          {t.type === "combo" && <Field label="Keys (all held)"><KeyCapture mode="combo" value={t.keys} onChange={(k) => update((x) => { x.trigger = { type: "combo", keys: k }; })} /></Field>}
          {t.type === "group" && (
            <Field label="Group">
              <Select value={t.groupId} onChange={(g) => update((x) => { x.trigger = { type: "group", groupId: g }; })}
                options={[{ value: "", label: "Choose…" }, ...preset.groups.map((g) => ({ value: g.id, label: `${g.name} (${g.keys.length} keys)` }))]} />
            </Field>
          )}
          {t.type === "mouse" && (
            <Field label="Button">
              <Select value={t.button} onChange={(b) => update((x) => { x.trigger = { type: "mouse", button: b }; })}
                options={[{ value: "left", label: "Left" }, { value: "right", label: "Right" }, { value: "middle", label: "Middle" }, { value: "x1", label: "Side button 1 (back)" }, { value: "x2", label: "Side button 2 (forward)" }]} />
            </Field>
          )}
          {t.type === "wheel" && (
            <Field label="Direction">
              <Select value={t.dir} onChange={(d) => update((x) => { x.trigger = { type: "wheel", dir: d }; })}
                options={[{ value: "any", label: "Any direction" }, { value: "up", label: "Up" }, { value: "down", label: "Down" }, { value: "left", label: "Tilt left" }, { value: "right", label: "Tilt right" }]} />
            </Field>
          )}
          {t.type === "hand" && (
            <Field label="When the hand…">
              <Select value={`${t.handId}/${t.anchorId}/${t.state}`} onChange={(v) => { const [handId, anchorId, state] = v.split("/"); update((x) => { x.trigger = { type: "hand", handId, anchorId, state: state as "moving" | "at" }; }); }}
                options={preset.hands.flatMap((h) => h.anchors.flatMap((a) => [{ value: `${h.id}/${a.id}/moving`, label: `${h.name} is moving to ${a.name}` }, { value: `${h.id}/${a.id}/at`, label: `${h.name} is at ${a.name}` }]))} />
            </Field>
          )}
          {t.type === "pen" && <PenStateFields state={t.state} minPressure={t.minPressure} onChange={(state, minPressure) => update((x) => { x.trigger = { type: "pen", state, minPressure }; })} />}
          {t.type === "penButton" && <Field label="Button"><Select value={t.button} onChange={(v) => update((x) => { x.trigger = { type: "penButton", button: v }; })} options={PEN_BUTTON_OPTIONS} /></Field>}
          {t.type === "manual" && <div className="hint">Fire it from the Dashboard, the Live Preview, or a hotkey (Hotkeys → “Trigger custom animation”).</div>}
          {t.type === "anyKey" && <div className="hint">Reacts to any tracked key, even unmapped ones (they stay anonymous).</div>}
        </div>
      </div>

      <div className="editor-section">
        <h4>Show…</h4>
        <div className="grid2">
          <Field label="Target">
            <Select value={m.clipId ? "clip" : m.poseId ? "pose" : "component"} onChange={(v) => update((x) => { x.poseId = v === "pose" ? (preset.poses[0]?.id ?? null) : null; x.clipId = v === "clip" ? (preset.clips[0]?.id ?? null) : null; if (v === "clip" && x.behavior === "oneshot") x.duration = 0; })}
              options={[{ value: "component", label: "One part" }, { value: "pose", label: `A pose (many parts)${preset.poses.length ? "" : " — none yet"}` }, { value: "clip", label: `An animation${preset.clips.length ? "" : " — none yet"}` }]} />
          </Field>
          {m.clipId !== null ? (
            <Field label="Animation" hint="Create animations in the Animation Editor">
              <Select value={m.clipId} onChange={(id) => update((x) => { x.clipId = id; })}
                options={preset.clips.map((c) => ({ value: c.id, label: `${c.name} (${(c.durationMs / 1000).toFixed(2)} s${c.loop ? ", loop" : ""})` }))} />
            </Field>
          ) : m.poseId !== null ? (
            <Field label="Pose" hint="Create poses in the Rig Editor (Save as pose)">
              <Select value={m.poseId} onChange={(id) => update((x) => { x.poseId = id; })}
                options={preset.poses.map((p) => ({ value: p.id, label: `${p.name} (${p.entries.length} parts)` }))} />
            </Field>
          ) : ownPart !== undefined ? (
            <Field label="Component" hint="A binding always changes its own part"><input value={ownPart} disabled /></Field>
          ) : (
            <Field label="Component" hint="Moving a part also moves everything attached to it">
              <Select value={m.componentId} onChange={(id) => update((x) => { x.componentId = id; })}
                options={[{ value: "", label: "Choose…" }, ...componentOptions(preset.components)]} />
            </Field>
          )}
          {m.clipId === null && <Field label="How">
            <Select value={m.mode} onChange={(v) => update((x) => { x.mode = v; })}
              options={[{ value: "replace", label: "Replace (highest priority wins)" }, { value: "overlay", label: "Overlay image on top" }, { value: "additive", label: "Add motion on top" }]} />
          </Field>}
          {m.poseId === null && m.clipId === null && m.mode !== "additive" && (
            <Field label="Artwork">
              {m.mode === "replace" && m.keepImage ? (
                <div className="hint">Keeps the current image (only moves/rotates/scales it).</div>
              ) : (
                <AssetPicker value={m.assetId} onChange={(id) => update((x) => { x.assetId = id; })} noneLabel={m.mode === "replace" ? "Hide part" : "None"} />
              )}
            </Field>
          )}
        </div>
        {m.clipId !== null && <div className="hint">While held loops (or holds the last frame) · Play once plays the whole animation (Duration 0 = its length) · Toggle loops until pressed again. Transition fades it in and out.</div>}
        {m.poseId !== null && <div className="hint">The pose decides each part's motion and art; priority and timing below still apply per part.</div>}
        {m.mode === "additive" && <div className="hint">Adds this offset / rotation / scale on top of whatever the part currently shows — stack small motions (a finger tap on a moving hand).</div>}
        {m.poseId === null && m.clipId === null && m.mode === "replace" && <Toggle label="Keep current image, just animate it" hint="Use offset / rotation / scale below to move the existing art (e.g. a hand reaching for a key)." checked={m.keepImage} onChange={(v) => update((x) => { x.keepImage = v; })} />}
      </div>

      <div className="editor-section">
        <h4>Behaviour</h4>
        <div className="grid3">
          <Field label="Behaviour">
            <Select value={m.behavior} onChange={(v) => update((x) => { x.behavior = v; })}
              options={[{ value: "hold", label: "While held" }, { value: "oneshot", label: "Play once" }, { value: "toggle", label: "Toggle on/off" }]} />
          </Field>
          <Field label="Priority" hint="Higher wins"><NumberInput value={m.priority} onChange={(v) => update((x) => { x.priority = Math.round(v); })} /></Field>
          <Field label={m.behavior === "oneshot" ? "Duration" : "Min. pulse"} hint={m.behavior === "oneshot" ? "0 = animation length" : "Scroll/manual pulses"}>
            <NumberInput value={m.duration} min={0} suffix="ms" onChange={(v) => update((x) => { x.duration = v; })} />
          </Field>
          <Field label="Transition"><NumberInput value={m.transitionMs} min={0} max={5000} suffix="ms" onChange={(v) => update((x) => { x.transitionMs = v; })} /></Field>
          <Field label="Easing">
            <Select value={m.easing} onChange={(v) => update((x) => { x.easing = v; })}
              options={[{ value: "ease-out", label: "Smooth stop" }, { value: "linear", label: "Linear" }, { value: "ease-in-out", label: "Smooth in & out" }, { value: "overshoot", label: "Bouncy overshoot" }]} />
          </Field>
          <Field label="Theme">
            <Select value={m.artSetId ?? ""} onChange={(v) => update((x) => { x.artSetId = v || null; })}
              options={[{ value: "", label: "All themes" }, ...preset.artSets.map((a) => ({ value: a.id, label: `Only “${a.name}”` }))]} />
          </Field>
          <div className="field"><span className="field-label">&nbsp;</span><Toggle label="Loop frames" checked={m.loop} onChange={(v) => update((x) => { x.loop = v; })} /></div>
        </div>
      </div>

      {m.poseId === null && m.clipId === null && <div className="editor-section">
        <h4>Move / rotate / scale while active</h4>
        <div className="grid4">
          <Field label="Offset X"><NumberInput value={m.offsetX} suffix="px" onChange={(v) => update((x) => { x.offsetX = v; })} /></Field>
          <Field label="Offset Y" hint="+ up"><NumberInput value={flipY(m.offsetY)} suffix="px" onChange={(v) => update((x) => { x.offsetY = flipY(v); })} /></Field>
          <Field label="Rotate"><NumberInput value={m.rotate} suffix="°" onChange={(v) => update((x) => { x.rotate = v; })} /></Field>
          <Field label="Scale"><NumberInput value={m.scale} step={0.05} min={0.01} onChange={(v) => update((x) => { x.scale = v; })} /></Field>
        </div>
      </div>}

      {m.behavior === "hold" && m.mode === "replace" && m.poseId === null && m.clipId === null && (
        <div className="editor-section">
          <h4>On release (optional)</h4>
          <div className="grid2">
            <Field label="Release artwork"><AssetPicker value={m.releaseAssetId} onChange={(id) => update((x) => { x.releaseAssetId = id; })} noneLabel="No release frame" /></Field>
            <Field label="Show for"><NumberInput value={m.releaseMs} min={0} suffix="ms" onChange={(v) => update((x) => { x.releaseMs = v; })} /></Field>
          </div>
        </div>
      )}
    </Card>
  );
}

/** Folder tree as indented select options ("Parent / Child"). */
function folderOptions(folders: MappingFolder[], parentId: string | null = null, prefix = ""): { value: string; label: string }[] {
  return folders.filter((f) => f.parentId === parentId).flatMap((f) => [{ value: f.id, label: prefix + f.name }, ...folderOptions(folders, f.id, `${prefix}${f.name} / `)]);
}

function GroupsModal({ onClose }: { onClose: () => void }) {
  const { preset, editPreset } = useStore();
  const [selId, setSelId] = useState<string | null>(preset?.groups[0]?.id ?? null);
  if (!preset) return null;
  const g = preset.groups.find((x) => x.id === selId);
  const upd = (fn: (g: KeyGroup) => void) => editPreset((p) => { const x = p.groups.find((y) => y.id === selId); if (x) fn(x); });
  const used = (id: string) => preset.mappings.filter((m) => m.trigger.type === "group" && m.trigger.groupId === id).length;
  return (
    <Modal title="Key groups" wide onClose={onClose}>
      <p className="hint">Groups let one mapping react to many keys (e.g. all left-hand keys → left paw pressing). Only keys used by your mappings are ever tracked.</p>
      <div className="groups-layout">
        <div className="group-list">
          {preset.groups.map((x) => (
            <button key={x.id} className={`group-row ${x.id === selId ? "sel" : ""}`} onClick={() => setSelId(x.id)}>
              <span className="swatch" style={{ background: x.color }} />{x.name}<span className="hint">{x.keys.length}</span>
            </button>
          ))}
          <button className="btn small" onClick={() => { const id = uid(); editPreset((p) => { p.groups.push({ id, name: "New group", color: "#7C6CF2", keys: [], zone: false }); }); setSelId(id); }}><Plus size={14} /> New group</button>
        </div>
        {g ? (
          <div className="col">
            <div className="row gap">
              <input className="grow" value={g.name} onChange={(e) => upd((x) => { x.name = e.target.value; })} />
              <input type="color" value={g.color} onChange={(e) => upd((x) => { x.color = e.target.value; })} />
              <select value="" onChange={(e) => { const keys = GROUP_TEMPLATES[e.target.value]; if (keys) upd((x) => { x.keys = [...new Set([...x.keys, ...keys])]; }); }}>
                <option value="">Add template…</option>
                {Object.keys(GROUP_TEMPLATES).map((k) => <option key={k}>{k}</option>)}
              </select>
              <button className="btn small" onClick={() => upd((x) => { x.keys = []; })}>Clear</button>
              <ConfirmButton className="btn small danger" onConfirm={() => { editPreset((p) => { p.groups = p.groups.filter((y) => y.id !== g.id); }); setSelId(null); }}
                confirmText={used(g.id) ? `Used by ${used(g.id)}! Delete?` : "Delete?"}><Trash2 size={14} /></ConfirmButton>
            </div>
            <p className="hint">Click keys to add or remove them.</p>
            <VirtualKeyboard selected={new Set(g.keys)} onKey={(code) => upd((x) => { x.keys = x.keys.includes(code) ? x.keys.filter((k) => k !== code) : [...x.keys, code]; })} />
          </div>
        ) : <Empty title="Select or create a group" />}
      </div>
    </Modal>
  );
}

function JsonModal({ onClose }: { onClose: () => void }) {
  const { preset, setPreset, toast } = useStore();
  const initial = useMemo(() => JSON.stringify(preset, null, 2), [preset]);
  const [text, setText] = useState(initial);
  const [error, setError] = useState("");
  return (
    <Modal title="Advanced: preset JSON" wide onClose={onClose}
      footer={<>
        <span className="hint grow">Changes are validated; unknown fields are dropped and missing ones get defaults.</span>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={() => {
          try {
            const parsed = JSON.parse(text);
            const p = normalizePreset({ ...parsed, id: preset!.id });
            setPreset(p);
            toast("Preset updated", "success");
            onClose();
          } catch (e) { setError(String(e)); }
        }}>Apply</button>
      </>}>
      {error && <div className="banner bad small">{error}</div>}
      <textarea className="code" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); setError(""); }} />
    </Modal>
  );
}
