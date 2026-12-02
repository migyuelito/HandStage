import { useState } from "react";
import { generateKeyboard, generateMouse, generateTablet, type MouseOptions, type TabletOptions } from "../../shared/devices";
import { keyLabel } from "../../shared/keys";
import { normalizeLabel } from "../../shared/schema";
import { PEN_BUTTONS, type Component, type DeviceBind, type Facing, type PenState, type Preset } from "../../shared/types";
import { useStore } from "../store";
import { AssetPicker } from "./AssetPicker";
import { Field, KeyCapture, Modal, NumberInput, Select, Toggle } from "./ui";

type Set = (fn: (c: Component) => void) => void;

const BIND_KINDS = [
  { value: "none", label: "Not bound" },
  { value: "key", label: "A key" },
  { value: "mouse", label: "A mouse button" },
  { value: "wheel", label: "The scroll wheel" },
  { value: "pen", label: "The pen (near / hovering / touching)" },
  { value: "penButton", label: "A pen or tablet button" },
];

export const PEN_STATE_OPTIONS: { value: PenState; label: string }[] = [
  { value: "near", label: "Near the tablet (hovering or touching)" },
  { value: "hover", label: "Hovering (not touching)" },
  { value: "contact", label: "Touching (drawing)" },
];
export const penButtonLabel = (b: string) => b === "barrel" ? "Pen side button" : b === "eraser" ? "Eraser" : b.startsWith("tablet") ? `Tablet button ${b.slice(6)}` : b;
export const PEN_BUTTON_OPTIONS = PEN_BUTTONS.map((b) => ({ value: b as string, label: penButtonLabel(b) }));

/** Pen state + pressure threshold fields (used by bindings and mappings). */
export function PenStateFields({ state, minPressure, onChange }: { state: PenState; minPressure: number; onChange: (state: PenState, minPressure: number) => void }) {
  return (
    <>
      <Field label="When the pen is"><Select value={state} onChange={(v) => onChange(v, minPressure)} options={PEN_STATE_OPTIONS} /></Field>
      {state === "contact" && (
        <Field label="Minimum pressure" hint="0 = any touch. Use two mappings (e.g. 0 and 60 %) for light vs hard strokes.">
          <NumberInput value={Math.round(minPressure * 100)} min={0} max={100} suffix="%" onChange={(v) => onChange(state, Math.max(0, Math.min(1, v / 100)))} />
        </Field>
      )}
    </>
  );
}

/** Property-panel section: bind a part to a device input and style its press / release. */
export function BindingSection({ c, set }: { c: Component; set: Set }) {
  const b = c.bind;
  const kind = b?.kind ?? "none";
  const setBind = (v: DeviceBind | null) => set((x) => { x.bind = v; });
  return (
    <>
      <h4 className="mt">Device binding</h4>
      <p className="hint">A bound part reacts to its own input with no mapping needed: individual keys, mouse buttons, the wheel or lighting.</p>
      <div className="grid2">
        <Field label="Reacts to">
          <Select value={kind} onChange={(k) => setBind(k === "key" ? { kind: "key", code: "KeyA" } : k === "mouse" ? { kind: "mouse", button: "left" } : k === "wheel" ? { kind: "wheel", dir: "any" } : k === "pen" ? { kind: "pen", state: "contact", minPressure: 0 } : k === "penButton" ? { kind: "penButton", button: "barrel" } : null)} options={BIND_KINDS} />
        </Field>
        {b?.kind === "key" && <Field label="Key"><KeyCapture value={[b.code]} onChange={(k) => set((x) => { x.bind = { kind: "key", code: k[0] }; if (x.label && (!x.label.text || x.label.text === keyLabel(b.code))) x.label.text = keyLabel(k[0]); })} /></Field>}
        {b?.kind === "mouse" && (
          <Field label="Button">
            <Select value={b.button} onChange={(v) => setBind({ kind: "mouse", button: v })}
              options={[{ value: "left", label: "Left" }, { value: "right", label: "Right" }, { value: "middle", label: "Middle" }, { value: "x1", label: "Side (back)" }, { value: "x2", label: "Side (forward)" }, { value: "any", label: "Any button (lighting)" }]} />
          </Field>
        )}
        {b?.kind === "pen" && <PenStateFields state={b.state} minPressure={b.minPressure} onChange={(state, minPressure) => setBind({ kind: "pen", state, minPressure })} />}
        {b?.kind === "penButton" && <Field label="Button"><Select value={b.button} onChange={(v) => setBind({ kind: "penButton", button: v })} options={PEN_BUTTON_OPTIONS} /></Field>}
        {b?.kind === "wheel" && (
          <Field label="Direction">
            <Select value={b.dir} onChange={(v) => setBind({ kind: "wheel", dir: v })}
              options={[{ value: "any", label: "Any" }, { value: "up", label: "Up" }, { value: "down", label: "Down" }, { value: "left", label: "Tilt left" }, { value: "right", label: "Tilt right" }]} />
          </Field>
        )}
      </div>
      {b && (
        <>
          <div className="grid2">
            <Field label="While pressed">
              <Select value={c.press.mode === "overlay" ? "overlay" : c.press.keepImage ? "keep" : "swap"}
                onChange={(v) => set((x) => { x.press.mode = v === "overlay" ? "overlay" : "replace"; x.press.keepImage = v === "keep"; })}
                options={[{ value: "keep", label: "Keep art, just move" }, { value: "swap", label: "Swap to pressed art" }, { value: "overlay", label: "Show a glow / overlay" }]} />
            </Field>
            {(c.press.mode === "overlay" || !c.press.keepImage) && (
              <Field label={c.press.mode === "overlay" ? "Overlay art" : "Pressed art"}>
                <AssetPicker value={c.press.assetId} onChange={(id) => set((x) => { x.press.assetId = id; })} noneLabel={c.press.mode === "overlay" ? "None" : "Hide part"} />
              </Field>
            )}
          </div>
          <div className="grid4">
            <Field label="Move X"><NumberInput value={c.press.dx} onChange={(v) => set((x) => { x.press.dx = v; })} /></Field>
            <Field label="Move Y"><NumberInput value={c.press.dy} onChange={(v) => set((x) => { x.press.dy = v; })} /></Field>
            <Field label="Rotate"><NumberInput value={c.press.rotation} suffix="°" onChange={(v) => set((x) => { x.press.rotation = v; })} /></Field>
            <Field label="Scale"><NumberInput value={c.press.scale} step={0.02} min={0.01} onChange={(v) => set((x) => { x.press.scale = v; })} /></Field>
          </div>
          <div className="grid3">
            <Field label="Transition"><NumberInput value={c.press.transitionMs} min={0} suffix="ms" onChange={(v) => set((x) => { x.press.transitionMs = v; })} /></Field>
            <Field label="Easing">
              <Select value={c.press.easing} onChange={(v) => set((x) => { x.press.easing = v; })}
                options={[{ value: "ease-out", label: "Smooth stop" }, { value: "linear", label: "Linear" }, { value: "ease-in-out", label: "Smooth in & out" }, { value: "overshoot", label: "Bouncy" }]} />
            </Field>
            <Field label="Priority" hint="Mappings above this win"><NumberInput value={c.press.priority} onChange={(v) => set((x) => { x.press.priority = Math.round(v); })} /></Field>
          </div>
          {c.press.mode === "replace" && (
            <div className="grid2">
              <Field label="Release frame (optional)"><AssetPicker value={c.press.releaseAssetId} onChange={(id) => set((x) => { x.press.releaseAssetId = id; })} noneLabel="None" /></Field>
              <Field label="Show release for"><NumberInput value={c.press.releaseMs} min={0} suffix="ms" onChange={(v) => set((x) => { x.press.releaseMs = v; })} /></Field>
            </div>
          )}
        </>
      )}
    </>
  );
}

/** Property-panel section: key legend / drawn keycap. */
export function LabelSection({ c, set }: { c: Component; set: Set }) {
  const lb = c.label;
  return (
    <>
      <div className="layers-head">
        <h4>Label <span className="hint">(key legend)</span></h4>
        <Toggle checked={!!lb} onChange={(v) => set((x) => { x.label = v ? normalizeLabel({ text: x.bind?.kind === "key" ? keyLabel(x.bind.code) : x.name, style: x.assetId ? "text" : "keycap" }) : null; })} />
      </div>
      {lb && (
        <>
          <div className="grid3">
            <Field label="Text"><input value={lb.text} onChange={(e) => set((x) => { x.label!.text = e.target.value; })} /></Field>
            <Field label="Size"><NumberInput value={lb.size} min={4} max={200} suffix="px" onChange={(v) => set((x) => { x.label!.size = v; })} /></Field>
            <Field label="Colour"><input type="color" value={lb.color} onChange={(e) => set((x) => { x.label!.color = e.target.value; })} /></Field>
          </div>
          <div className="grid3">
            <Field label="Style">
              <Select value={lb.style} onChange={(v) => set((x) => { x.label!.style = v; })} options={[{ value: "text", label: "Text only" }, { value: "keycap", label: "Drawn keycap" }]} />
            </Field>
            {lb.style === "keycap" && <Field label="Width"><NumberInput value={lb.width} min={4} suffix="px" onChange={(v) => set((x) => { x.label!.width = v; })} /></Field>}
            {lb.style === "keycap" && <Field label="Height"><NumberInput value={lb.height} min={4} suffix="px" onChange={(v) => set((x) => { x.label!.height = v; })} /></Field>}
          </div>
        </>
      )}
    </>
  );
}

/** Dialog: build a drawing tablet with a stylus that follows the pen. */
export function TabletModal({ onClose, commit }: { onClose: () => void; commit: (fn: (p: Preset) => void) => void }) {
  const [w, setW] = useState(260), [h, setH] = useState(160), [buttons, setButtons] = useState(2);
  const [art, setArt] = useState<NonNullable<TabletOptions["art"]>>({});
  const [facing, setFacing] = useState<Facing>("across");
  return (
    <Modal title="Build a drawing tablet" onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => { commit((p) => { generateTablet(p, { width: w, height: h, buttons, art, facing }); }); onClose(); }}>Build tablet</button></>}>
      <p className="hint">Creates a tablet group: body, a drawing area that lights up while the pen is near, express keys, and a stylus that follows your pen across the area, leans with its tilt and dips with pressure. The nib lights up while drawing; the side button has its own part. Attach your hand art to the “Stylus” part so the hand moves with the pen. Parts without art get placeholders.</p>
      <div className="grid3">
        <Field label="Drawing area width"><NumberInput value={w} min={40} max={2000} suffix="px" onChange={setW} /></Field>
        <Field label="Drawing area height"><NumberInput value={h} min={40} max={2000} suffix="px" onChange={setH} /></Field>
        <Field label="Express keys"><NumberInput value={buttons} min={0} max={8} onChange={(v) => setButtons(Math.round(v))} /></Field>
      </div>
      <FacingField value={facing} onChange={setFacing} />
      <div className="grid3">
        <Field label="Tablet art"><AssetPicker value={art.body ?? null} onChange={(id) => setArt((a) => ({ ...a, body: id }))} noneLabel="Placeholder" /></Field>
        <Field label="Pen art" hint="Drawn with its bottom at the nib"><AssetPicker value={art.pen ?? null} onChange={(id) => setArt((a) => ({ ...a, pen: id }))} noneLabel="Placeholder" /></Field>
        <Field label="Nib glow"><AssetPicker value={art.nib ?? null} onChange={(id) => setArt((a) => ({ ...a, nib: id }))} noneLabel="Placeholder" /></Field>
      </div>
    </Modal>
  );
}

/** Dialog: build a keyboard from individual bound keys. */
export function KeyboardModal({ onClose, commit }: { onClose: () => void; commit: (fn: (p: Preset) => void) => void }) {
  const { preset, library } = useStore();
  const [main, setMain] = useState(true), [nav, setNav] = useState(false), [numpad, setNumpad] = useState(false);
  const [only, setOnly] = useState("");
  const [unit, setUnit] = useState(38), [gap, setGap] = useState(4);
  const [cap, setCap] = useState<string | null>(null), [pressed, setPressed] = useState<string | null>(null), [body, setBody] = useState<string | null>(null);
  const [labels, setLabels] = useState(true);
  const [facing, setFacing] = useState<Facing>("across");
  if (!preset) return null;
  const subset = preset.groups.find((g) => g.id === only)?.keys;
  return (
    <Modal title="Build a keyboard from individual keys" onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => { commit((p) => { generateKeyboard(p, library, { sections: { main, nav, numpad }, onlyKeys: subset, unit, gap, keycapAssetId: cap, pressedAssetId: pressed, bodyAssetId: body, labels, facing }); }); onClose(); }}>Build keyboard</button></>}>
      <p className="hint">Creates one part per physical key, each bound to its key with a built-in press animation. Every key can be restyled, moved, re-bound or deleted afterwards. A single keyboard image keeps working too — this is optional.</p>
      <div className="row gap wrap">
        <Toggle label="Main block" checked={main} onChange={setMain} />
        <Toggle label="Navigation & arrows" checked={nav} onChange={setNav} />
        <Toggle label="Numpad" checked={numpad} onChange={setNumpad} />
      </div>
      <Field label="Only these keys (optional)" hint="Build just a zone or key group, e.g. a WASD pad. Keys keep their layout positions.">
        <Select value={only} onChange={setOnly} options={[{ value: "", label: "All keys of the chosen blocks" }, ...preset.groups.map((g) => ({ value: g.id, label: `${g.zone ? "Zone" : "Group"}: ${g.name} (${g.keys.length})` }))]} />
      </Field>
      <div className="grid2">
        <Field label="Key size"><NumberInput value={unit} min={10} max={200} suffix="px" onChange={setUnit} /></Field>
        <Field label="Gap"><NumberInput value={gap} min={0} max={50} suffix="px" onChange={setGap} /></Field>
      </div>
      <FacingField value={facing} onChange={setFacing} hint="Across the desk puts the space bar at the top, towards your arms." />
      <div className="grid3">
        <Field label="Keycap art" hint="Stretched to each key; none = drawn keycaps"><AssetPicker value={cap} onChange={setCap} noneLabel="Drawn keycaps" /></Field>
        <Field label="Pressed keycap art" hint="Optional; else keys sink when pressed"><AssetPicker value={pressed} onChange={setPressed} noneLabel="Sink & shrink" /></Field>
        <Field label="Keyboard body art"><AssetPicker value={body} onChange={setBody} noneLabel="No body" /></Field>
      </div>
      <Toggle label="Key labels" checked={labels} onChange={setLabels} />
    </Modal>
  );
}

const MOUSE_PARTS: { key: keyof NonNullable<MouseOptions["art"]>; label: string; hint: string }[] = [
  { key: "body", label: "Body", hint: "always shown" },
  { key: "left", label: "Left button", hint: "shown while pressed" },
  { key: "right", label: "Right button", hint: "shown while pressed" },
  { key: "middle", label: "Middle button", hint: "shown while pressed" },
  { key: "wheel", label: "Scroll wheel", hint: "shown while scrolling" },
  { key: "x1", label: "Side (back)", hint: "shown while pressed" },
  { key: "x2", label: "Side (forward)", hint: "shown while pressed" },
  { key: "lighting", label: "Lighting", hint: "shown while any button is held" },
];

/** Which way a generated device faces (see Facing). Shared by the device builders and the hand template. */
export function FacingField({ value, onChange, hint }: { value: Facing; onChange: (v: Facing) => void; hint?: string }) {
  return (
    <Field label="Faces" hint={hint ?? "Match your hands: across the desk = arms come in from the top (like the sample)."}>
      <Select value={value} onChange={onChange} options={[
        { value: "across", label: "Across the desk (viewer faces you, mirrored like a webcam)" },
        { value: "behind", label: "Over the shoulder (viewer sees what you see)" },
      ]} />
    </Field>
  );
}

/** Dialog: build a mouse from independent bound parts. */
export function MouseModal({ onClose, commit }: { onClose: () => void; commit: (fn: (p: Preset) => void) => void }) {
  const [art, setArt] = useState<NonNullable<MouseOptions["art"]>>({});
  const [facing, setFacing] = useState<Facing>("across");
  return (
    <Modal title="Build a mouse from parts" onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => { commit((p) => { generateMouse(p, { art, facing }); }); onClose(); }}>Build mouse</button></>}>
      <p className="hint">Creates a mouse group with a body and parts bound to each button, the wheel, the side buttons and lighting. Button art appears over the body while pressed (glows). Parts without art get a small labelled placeholder you can replace later. The mouse is independent of any hand.</p>
      <FacingField value={facing} onChange={setFacing} hint="Draw mouse art as seen from your chair (buttons up); across the desk flips it so the buttons face the viewer." />
      <div className="grid2">
        {MOUSE_PARTS.map((m) => (
          <Field key={m.key} label={m.label} hint={m.hint}>
            <AssetPicker value={art[m.key] ?? null} onChange={(id) => setArt((a) => ({ ...a, [m.key]: id }))} noneLabel="Placeholder" />
          </Field>
        ))}
      </div>
    </Modal>
  );
}
