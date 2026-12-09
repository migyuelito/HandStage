import { useEffect, useState } from "react";
import { Plus, Trash2, Hand, MapPin, Crosshair, Wand2, Copy, ClipboardPaste, MousePointerClick, Navigation } from "lucide-react";
import type { Renderer } from "../../shared/renderer";
import { componentOptions, descendants, indexRig } from "../../shared/rig";
import { addHand, addRule, addZone, captureAnchor, deleteAnchor, HALF_KEYS, isAutoAnchor, resetAnchor, setAnchorTarget, setupMouseKeyboard } from "../../shared/handOps";
import { normalizeGroup, uid } from "../../shared/schema";
import { keyLabel } from "../../shared/keys";
import type { Anchor, HandDef, Preset, RouteRule } from "../../shared/types";
import { Card, ConfirmButton, Empty, Field, KeyCapture, Modal, NumberInput, Select, Toggle } from "../components/ui";
import { Preview } from "../components/Preview";
import { VirtualKeyboard } from "../components/VirtualKeyboard";
import { useStore } from "../store";
import { Split } from "../workspace";
import { flipY, fromEditor, toEditor } from "../../shared/canvasCoords";

/** Keyboard zones + hand-to-device routing (hands, anchors, rules) for the live view. */
export function HandsPage() {
  const { preset, editPreset, setPage } = useStore();
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  if (!preset) return null;
  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Hands &amp; Zones</h1>
          <p className="sub">Define keyboard zones, then let hands move between devices: a hand rests at an <b>anchor</b> (on the mouse, on the keyboard…) and <b>rules</b> decide when it travels. The mouse is a separate part, so it stays put and keeps reacting while the hand is away.</p>
        </div>
        <button className="btn ghost" onClick={() => setPage("layout")}>Open Rig Editor</button>
      </div>
      <ZoneEditor />
      <Split id="hands" fill panes={[{ min: 380 }, { size: 460, min: 320, max: 1100 }]}>
        <div className="col">
          {preset.hands.length === 0 && (
            <Card><Empty icon={<Hand size={28} />} title="No routed hands in this view">Pick the part that is your hand (e.g. the right paw group). Everything attached to it travels with it.</Empty></Card>
          )}
          {preset.hands.length > 0 && (
            <Card>
              <Toggle label="Suppress interaction animations during travel" checked={preset.animation.travelLock} onChange={(v) => editPreset((p) => { p.animation.travelLock = v; })}
                hint="Animation Travel Lock: while a hand travels between anchors, its press / click / key animations wait. They start when it arrives, only if the input is still held. Movement and “hand moving” mappings are unaffected. Each rule can override this." />
            </Card>
          )}
          {preset.hands.map((h) => <HandCard key={h.id} hand={h} preset={preset} renderer={renderer} />)}
          <AddHand onAdd={(componentId, name) => editPreset((p) => { addHand(p, componentId, name); }, { immediate: true })} />
        </div>
        <div className="col hands-side">
          <TestPanel renderer={renderer} setRenderer={setRenderer} />
        </div>
      </Split>
    </div>
  );
}

function ZoneEditor() {
  const { preset, editPreset, toast } = useStore();
  const [sel, setSel] = useState<string | null>(null);
  const [io, setIo] = useState(false);
  if (!preset) return null;
  const zones = preset.groups.filter((g) => g.zone);
  const zone = zones.find((z) => z.id === sel) ?? zones[0];
  const colors = new Map<string, string>();
  for (const z of zones) for (const k of z.keys) if (!colors.has(k) || z.id === zone?.id) colors.set(k, z.color);
  const users = (id: string) => preset.hands.flatMap((h) => h.rules.filter((r) => r.when.type === "zone" && r.when.groupId === id).map(() => h.name));
  const upd = (fn: (g: Preset["groups"][number]) => void) => zone && editPreset((p) => { fn(p.groups.find((g) => g.id === zone.id)!); });
  return (
    <Card title="Keyboard zones" actions={<>
      <button className="btn small ghost" onClick={() => setIo(true)}><Copy size={14} /> Import / export</button>
      <button className="btn small" onClick={() => { let id = ""; editPreset((p) => { id = addZone(p, `Zone ${zones.length + 1}`).id; }); setSel(id); }}><Plus size={14} /> New zone</button>
    </>}>
      <p className="hint">Zones are sets of physical keys (layout independent). Click keys to add or remove them from the selected zone. They are shared by all views and can also be used as key groups in Input Mapping.</p>
      <div className="chip-toggles">
        {zones.map((z) => (
          <button key={z.id} className={`chip-toggle ${z.id === zone?.id ? "on" : ""}`} onClick={() => setSel(z.id)}>
            <span className="swatch" style={{ background: z.color }} /> {z.name} <span className="hint">{z.keys.length}</span>
          </button>
        ))}
        {preset.groups.filter((g) => !g.zone).length > 0 && (
          <select value="" onChange={(e) => { const id = e.target.value; if (id) { editPreset((p) => { p.groups.find((g) => g.id === id)!.zone = true; }); setSel(id); } }}>
            <option value="">Use a key group as a zone…</option>
            {preset.groups.filter((g) => !g.zone).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        )}
      </div>
      {zone ? (
        <>
          <div className="row gap wrap">
            <input className="grow" value={zone.name} onChange={(e) => upd((g) => { g.name = e.target.value; })} />
            <input type="color" value={zone.color} onChange={(e) => upd((g) => { g.color = e.target.value; })} />
            <button className="btn small" onClick={() => upd((g) => { g.keys = [...new Set([...g.keys, ...HALF_KEYS.left])]; })}>+ Left half</button>
            <button className="btn small" onClick={() => upd((g) => { g.keys = [...new Set([...g.keys, ...HALF_KEYS.right])]; })}>+ Right half</button>
            <button className="btn small" onClick={() => upd((g) => { g.keys = []; })}>Clear</button>
            <button className="btn small ghost" title="Keep it as a key group but hide it here" onClick={() => upd((g) => { g.zone = false; })}>Not a zone</button>
            <ConfirmButton className="btn small danger" confirmText="Delete zone?" onConfirm={() => editPreset((p) => { p.groups = p.groups.filter((g) => g.id !== zone.id); })}><Trash2 size={14} /></ConfirmButton>
          </div>
          <VirtualKeyboard compact selected={new Set(zone.keys)} colors={colors}
            onKey={(code) => upd((g) => { g.keys = g.keys.includes(code) ? g.keys.filter((k) => k !== code) : [...g.keys, code]; })} />
          <span className="hint">{users(zone.id).length ? `Used by routing rules of: ${[...new Set(users(zone.id))].join(", ")}. Keys in zones used by rules are identified by the input engine (like mapped keys).` : "Not used by any routing rule yet."}</span>
        </>
      ) : <Empty title="No zones yet">Create one, or use the mouse ↔ keyboard setup below, which makes a “Right half” zone for you.</Empty>}
      {io && <ZoneIO onClose={() => setIo(false)} onImport={(n) => toast(`Imported ${n} zone(s)`, "success")} />}
    </Card>
  );
}

function ZoneIO({ onClose, onImport }: { onClose: () => void; onImport: (n: number) => void }) {
  const { preset, editPreset, toast } = useStore();
  const json = JSON.stringify((preset?.groups ?? []).filter((g) => g.zone), null, 2);
  const [text, setText] = useState("");
  return (
    <Modal title="Import / export zones" onClose={onClose}>
      <p className="hint">Zones are plain JSON. Copy them to share or back up; paste zones to import (existing zones with the same id are replaced). Presets also include their zones when exported.</p>
      <button className="btn small" onClick={() => navigator.clipboard.writeText(json).then(() => toast("Zones copied to the clipboard", "success"))}><Copy size={14} /> Copy all zones</button>
      <textarea className="code" style={{ minHeight: 180 }} placeholder="Paste zones JSON here" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn small primary" disabled={!text.trim()} onClick={() => {
        try {
          const raw = JSON.parse(text);
          const list = (Array.isArray(raw) ? raw : [raw]).map((g) => ({ ...normalizeGroup(g), zone: true }));
          editPreset((p) => { for (const g of list) { p.groups = p.groups.filter((x) => x.id !== g.id); p.groups.push(g); } });
          onImport(list.length);
          onClose();
        } catch (e) { toast(`Not valid zones JSON: ${String(e)}`, "error"); }
      }}><ClipboardPaste size={14} /> Import</button>
    </Modal>
  );
}

function AddHand({ onAdd }: { onAdd: (componentId: string, name: string) => void }) {
  const preset = useStore((s) => s.preset);
  const [comp, setComp] = useState("");
  if (!preset) return null;
  return (
    <Card>
      <div className="row gap wrap">
        <Hand size={16} className="muted" />
        <select className="grow" value={comp} onChange={(e) => setComp(e.target.value)}>
          <option value="">Choose the hand part to route…</option>
          {componentOptions(preset.components).filter((o) => !preset.hands.some((h) => h.componentId === o.value)).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button className="btn small primary" disabled={!comp} onClick={() => { onAdd(comp, preset.components.find((c) => c.id === comp)?.name ?? "Hand"); setComp(""); }}><Plus size={14} /> Add routed hand</button>
      </div>
    </Card>
  );
}

const WHEN: { value: RouteRule["when"]["type"]; label: string }[] = [
  { value: "zone", label: "A keyboard zone is used" },
  { value: "key", label: "A specific key is used" },
  { value: "mouse", label: "The mouse is used (click, scroll, move)" },
  { value: "pen", label: "The pen is near the drawing tablet" },
];

function HandCard({ hand, preset, renderer }: { hand: HandDef; preset: Preset; renderer: Renderer | null }) {
  const { editPreset, action } = useStore();
  const [live, setLive] = useState<{ target: string; override: string | null; moving: boolean } | null>(null);
  const idx = indexRig(preset.components);
  const upd = (fn: (h: HandDef) => void) => editPreset((p) => { fn(p.hands.find((x) => x.id === hand.id)!); });
  const zones = preset.groups.filter((g) => g.zone);
  const anchorName = (id: string) => hand.anchors.find((a) => a.id === id)?.name ?? "?";

  useEffect(() => {
    if (!renderer) return;
    const t = window.setInterval(() => {
      const c = renderer.engine.hands.get(hand.id);
      setLive(c ? { target: c.target, override: c.override, moving: c.moving } : null);
    }, 150);
    return () => clearInterval(t);
  }, [renderer, hand.id]);

  return (
    <Card title={<input className="title-input" value={hand.name} onChange={(e) => upd((h) => { h.name = e.target.value; })} />}
      actions={<>
        {live && <span className="tag on" title="Where the preview's hand is right now"><Navigation size={12} /> {live.moving ? "Travelling to " : "At "}{anchorName(live.target)}{live.override ? " (manual)" : ""}</span>}
        <ConfirmButton className="btn small danger" confirmText="Remove routing?" onConfirm={() => editPreset((p) => { p.hands = p.hands.filter((x) => x.id !== hand.id); })}><Trash2 size={14} /></ConfirmButton>
      </>}>
      <div className="grid2">
        <Field label="Hand part" hint="This part and everything attached to it moves">
          <Select value={hand.componentId} onChange={(id) => upd((h) => { h.componentId = id; })} options={[{ value: "", label: "Choose…" }, ...componentOptions(preset.components)]} />
        </Field>
        <Field label="Home (start / return) anchor">
          <Select value={hand.homeAnchorId} onChange={(id) => upd((h) => { h.homeAnchorId = id; })} options={hand.anchors.map((a) => ({ value: a.id, label: a.name }))} />
        </Field>
      </div>
      {!idx.byId.has(hand.componentId) && <div className="banner warn small">The hand part no longer exists in this view.</div>}

      <div className="editor-section">
        <h4><MapPin size={13} /> Anchors <span className="hint">— places the hand can rest</span></h4>
        <p className="hint">Attach each anchor to what it belongs to (the keyboard, the mouse, one of their attachment points…) and it follows that part when you move it or swap its art. Choosing a part puts the anchor right on it; fine-tune with X / Y (in that part's own space) or drag its pin in the Rig Editor.</p>
        {hand.anchors.map((a) => <AnchorRow key={a.id} hand={hand} a={a} preset={preset} renderer={renderer} />)}
        <div className="row gap">
          <button className="btn small" title="A new anchor on the hand's own position; then choose what it is attached to" onClick={() => editPreset((p) => { p.hands.find((x) => x.id === hand.id)!.anchors.push({ id: uid(), name: `Anchor ${hand.anchors.length + 1}`, on: "rest", partId: null, pointId: null, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }); })}><Plus size={13} /> Add anchor</button>
          <button className="btn small ghost" title="New anchor at the hand part's current Rig Editor position" onClick={() => editPreset((p) => { captureAnchor(p, hand.id, null, `Anchor ${hand.anchors.length + 1}`); })}><Crosshair size={13} /> Anchor from layout</button>
          <button className="btn small ghost" title="Return to automatic routing" onClick={() => action("handAuto", hand.id)}>Back to automatic</button>
        </div>
      </div>

      <div className="editor-section">
        <h4>Routing rules <span className="hint">— highest priority active rule decides where the hand goes</span></h4>
        {hand.rules.length === 0 && (
          <div className="banner info small">
            <span className="grow">No rules yet. Quick start: hand rests on the mouse and visits the keyboard while you type in a zone.</span>
            <button className="btn small primary" onClick={() => editPreset((p) => { setupMouseKeyboard(p, hand.id); }, { immediate: true })}><Wand2 size={14} /> Mouse ↔ keyboard setup</button>
          </div>
        )}
        {hand.rules.map((r, i) => {
          const ur = (fn: (x: RouteRule) => void) => upd((h) => { fn(h.rules[i]); });
          return (
            <div key={r.id} className={`rule-card ${r.enabled ? "" : "off"}`}>
              <div className="row gap">
                <Toggle checked={r.enabled} onChange={(v) => ur((x) => { x.enabled = v; })} />
                <input className="grow title-input" value={r.name} onChange={(e) => ur((x) => { x.name = e.target.value; })} />
                <ConfirmButton className="icon-btn small" confirmText="?" onConfirm={() => upd((h) => { h.rules.splice(i, 1); })}><Trash2 size={13} /></ConfirmButton>
              </div>
              <div className="grid3">
                <Field label="When">
                  <Select value={r.when.type} onChange={(t) => ur((x) => { x.when = t === "zone" ? { type: "zone", groupId: zones[0]?.id ?? "" } : t === "key" ? { type: "key", key: "Enter" } : t === "pen" ? { type: "pen" } : { type: "mouse" }; })} options={WHEN} />
                </Field>
                {r.when.type === "zone" && (
                  <Field label="Zone">
                    <Select value={r.when.groupId} onChange={(g) => ur((x) => { x.when = { type: "zone", groupId: g }; })}
                      options={[{ value: "", label: "Choose…" }, ...zones.map((z) => ({ value: z.id, label: `${z.name} (${z.keys.length} keys)` }))]} />
                  </Field>
                )}
                {r.when.type === "key" && <Field label="Key"><KeyCapture value={[r.when.key]} onChange={(k) => ur((x) => { x.when = { type: "key", key: k[0] }; })} /></Field>}
                <Field label="Go to">
                  <Select value={r.anchorId} onChange={(a) => ur((x) => { x.anchorId = a; })} options={hand.anchors.map((a) => ({ value: a.id, label: a.name }))} />
                </Field>
              </div>
              <div className="grid4">
                <Field label="Priority" hint="Higher wins"><NumberInput value={r.priority} onChange={(v) => ur((x) => { x.priority = Math.round(v); })} /></Field>
                <Field label="Delay" hint="Ignore shorter taps"><NumberInput value={r.delayMs} min={0} suffix="ms" onChange={(v) => ur((x) => { x.delayMs = v; })} /></Field>
                <Field label="Linger" hint="Stays active after input stops"><NumberInput value={r.holdMs} min={0} suffix="ms" onChange={(v) => ur((x) => { x.holdMs = v; })} /></Field>
                <Field label="Travel time"><NumberInput value={r.durationMs} min={0} suffix="ms" onChange={(v) => ur((x) => { x.durationMs = v; })} /></Field>
              </div>
              <div className="grid2">
                <Field label="Easing">
                  <Select value={r.easing} onChange={(v) => ur((x) => { x.easing = v; })}
                    options={[{ value: "ease-in-out", label: "Smooth in & out" }, { value: "ease-out", label: "Smooth stop" }, { value: "linear", label: "Linear" }, { value: "overshoot", label: "Bouncy overshoot" }]} />
                </Field>
                <Field label="Interaction animations on the way" hint="Animation Travel Lock for this rule">
                  <Select value={r.travelLock} onChange={(v) => ur((x) => { x.travelLock = v; })}
                    options={[{ value: "inherit", label: `Use the setting above (${preset.animation.travelLock ? "wait" : "play"})` }, { value: "on", label: "Wait until the hand arrives" }, { value: "off", label: "Play while travelling" }]} />
                </Field>
              </div>
            </div>
          );
        })}
        <button className="btn small" onClick={() => editPreset((p) => { addRule(p, hand.id, { name: `Rule ${hand.rules.length + 1}`, when: zones[0] ? { type: "zone", groupId: zones[0].id } : { type: "mouse" } }); })}><Plus size={13} /> Add rule</button>
      </div>

      <div className="editor-section">
        <h4>When nothing is active</h4>
        <div className="grid3">
          <Field label="Return home after" hint="0 = stay where it is"><NumberInput value={hand.returnAfterMs} min={0} suffix="ms" onChange={(v) => upd((h) => { h.returnAfterMs = v; })} /></Field>
          <Field label="Return travel time"><NumberInput value={hand.returnDurationMs} min={0} suffix="ms" onChange={(v) => upd((h) => { h.returnDurationMs = v; })} /></Field>
          <Field label="Equal priorities">
            <Select value={hand.tieBreak} onChange={(v) => upd((h) => { h.tieBreak = v; })} options={[{ value: "latest", label: "Follow the newest input" }, { value: "stay", label: "Stay at the current place" }]} />
          </Field>
        </div>
      </div>
    </Card>
  );
}

/** One anchor: what it is attached to, its offsets, and preview / go buttons. */
function AnchorRow({ hand, a, preset, renderer }: { hand: HandDef; a: Anchor; preset: Preset; renderer: Renderer | null }) {
  const { editPreset, action, toast } = useStore();
  const ua = (fn: (x: Anchor) => void) => editPreset((p) => { const x = p.hands.find((h) => h.id === hand.id)?.anchors.find((y) => y.id === a.id); if (x) fn(x); });
  const idx = indexRig(preset.components);
  const mine = new Set([hand.componentId, ...descendants(idx, hand.componentId)]);
  const part = a.on === "part" ? idx.byId.get(a.partId ?? "") : undefined;
  const missing = a.on === "part" && !part;
  const targets = [
    { value: "@rest", label: "The hand's own Rig Editor position" },
    { value: "@canvas", label: "A fixed place on the canvas" },
    ...(missing ? [{ value: a.partId ?? "", label: "(deleted part)" }] : []),
    ...componentOptions(preset.components).filter((o) => !mine.has(o.value)),
  ];
  const pick = (v: string) => editPreset((p) => { if (v.startsWith("@")) setAnchorTarget(p, hand.id, a.id, v.slice(1) as Anchor["on"]); else setAnchorTarget(p, hand.id, a.id, "part", v); });
  const scale = Math.abs(a.scaleX);
  return (
    <div className="rule-card">
      <div className="row gap wrap">
        <MapPin size={14} className="muted" />
        <input className="grow title-input" value={a.name} onChange={(e) => ua((x) => { x.name = e.target.value; })} />
        {a.id === hand.homeAnchorId && <span className="tag" title="Where the hand starts and returns to">Home</span>}
        {isAutoAnchor(a)
          ? <span className="tag on" title="Sits exactly on what it is attached to">Automatic</span>
          : <button className="btn small ghost" disabled={a.on === "canvas"} title={a.on === "canvas" ? "A canvas anchor has no target to return to: attach it to a part first" : "Put it back right on its target, with the hand's own rotation and scale"} onClick={() => editPreset((p) => { resetAnchor(p, hand.id, a.id); })}>Reset to automatic</button>}
        <button className="btn small ghost" title="Show the hand at this anchor in the test preview (Reset there to clear)" onClick={() => renderer?.input({ type: "hand", hand: hand.id, anchor: a.id })}>Preview</button>
        <button className="btn small ghost" title="Store where the hand part is now in the Rig Editor (rotation and scale relative to its saved home pose), then use Reset layout" onClick={() => editPreset((p) => { captureAnchor(p, hand.id, a.id); })}><Crosshair size={13} /> Set from layout</button>
        <button className="btn small" title="Send the live hand here (overrides rules, in OBS too)" onClick={() => action("handGoTo", `${hand.id}/${a.id}`)}>Go</button>
        <ConfirmButton className="icon-btn small" confirmText="?" onConfirm={() => editPreset((p) => { if (!deleteAnchor(p, hand.id, a.id)) toast("A hand needs at least one anchor", "error"); })}><Trash2 size={13} /></ConfirmButton>
      </div>
      <div className="grid2">
        <Field label="Attached to"><Select value={a.on === "part" ? a.partId ?? "" : `@${a.on}`} onChange={pick} options={targets} /></Field>
        {part && part.attachPoints.length > 0 && (
          <Field label="Attachment point">
            <Select value={a.pointId ?? ""} onChange={(pt) => editPreset((p) => { setAnchorTarget(p, hand.id, a.id, "part", part.id, pt || null); })}
              options={[{ value: "", label: "Part origin" }, ...part.attachPoints.map((x) => ({ value: x.id, label: x.name }))]} />
          </Field>
        )}
      </div>
      {missing && <div className="banner warn small">The part this anchor was attached to no longer exists, so the hand uses its own Rig Editor position. Choose a new target.</div>}
      <div className="grid4">
        <Field label="X" hint={a.on === "canvas" ? "0 = canvas centre, + right" : a.on === "rest" ? "added to the hand's X" : "in the part's space"}><NumberInput value={a.on === "canvas" ? toEditor(a.x, a.y, preset.canvas).x : a.x} onChange={(v) => ua((x) => { x.x = x.on === "canvas" ? fromEditor(v, 0, preset.canvas).x : v; })} /></Field>
        <Field label="Y" hint="+ up"><NumberInput value={a.on === "canvas" ? toEditor(a.x, a.y, preset.canvas).y : flipY(a.y)} onChange={(v) => ua((x) => { x.y = x.on === "canvas" ? fromEditor(0, v, preset.canvas).y : flipY(v); })} /></Field>
        <Field label="Rotation" hint="added to the hand's"><NumberInput value={a.rotation} suffix="°" onChange={(v) => ua((x) => { x.rotation = v; })} /></Field>
        <Field label="Scale" hint="times the hand's"><NumberInput value={scale} step={0.05} min={0.01} onChange={(v) => ua((x) => { const n = Math.max(0.01, Math.abs(v)); x.scaleX = Math.sign(x.scaleX || 1) * n; x.scaleY = Math.sign(x.scaleY || 1) * n; })} /></Field>
      </div>
    </div>
  );
}

/** Preview with simulated keys / mouse so routing can be tested without touching real devices. */
function TestPanel({ renderer, setRenderer }: { renderer: Renderer | null; setRenderer: (r: Renderer | null) => void }) {
  const preset = useStore((s) => s.preset);
  const [held, setHeld] = useState<Set<string>>(new Set());
  const colors = new Map<string, string>();
  for (const z of preset?.groups.filter((g) => g.zone) ?? []) for (const k of z.keys) colors.set(k, z.color);
  const press = (code: string, down: boolean) => {
    renderer?.input({ type: "key", code, down });
    setHeld((h) => { const n = new Set(h); down ? n.add(code) : n.delete(code); return n; });
  };
  return (
    <Card title="Test routing" actions={<span className="hint">Simulated input only affects this preview</span>}>
      <Preview className="hands-preview" onRenderer={setRenderer} />
      <div className="row gap">
        <button className="btn small" onPointerDown={() => renderer?.input({ type: "mouse", button: "left", down: true })} onPointerUp={() => renderer?.input({ type: "mouse", button: "left", down: false })}><MousePointerClick size={14} /> Click mouse</button>
        <button className="btn small" onClick={() => renderer?.input({ type: "wheel", dir: "down" })}>Scroll</button>
        <button className="btn small ghost" onClick={() => { renderer?.input({ type: "reset" }); setHeld(new Set()); }}>Reset</button>
      </div>
      <VirtualKeyboard compact active={held} colors={colors} onPress={press} />
      <span className="hint">{held.size ? `Holding ${[...held].map(keyLabel).join(" + ")}` : "Hold keys with the mouse (zone keys are tinted)."}</span>
    </Card>
  );
}
