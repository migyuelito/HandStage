import { useState } from "react";
import { generateKeyboard, generateMouse, generateTablet, type MouseOptions, type TabletOptions } from "../../shared/devices";
import { keyLabel } from "../../shared/keys";
import { normalizeLabel } from "../../shared/schema";
import { PEN_BUTTONS, type Component, type Facing, type PenState, type Preset } from "../../shared/types";
import { useStore } from "../store";
import { AssetPicker } from "./AssetPicker";
import { Field, Modal, NumberInput, Select, Toggle } from "./ui";

type Set = (fn: (c: Component) => void) => void;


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

/** The key of a part's first key binding, if any (default label text). */
export const firstKey = (c: Component) => { const t = c.bindings.find((b) => b.trigger.type === "key")?.trigger; return t?.type === "key" ? t.key : null; };

/** Property-panel section: key legend / drawn keycap. */
export function LabelSection({ c, set }: { c: Component; set: Set }) {
  const lb = c.label;
  return (
    <>
      <div className="layers-head">
        <h4>Label <span className="hint">(key legend)</span></h4>
        <Toggle checked={!!lb} onChange={(v) => set((x) => { x.label = v ? normalizeLabel({ text: firstKey(x) ? keyLabel(firstKey(x)!) : x.name, style: x.assetId ? "text" : "keycap" }) : null; })} />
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
