import { describe, expect, it } from "vitest";
import { addClip, clipTime, deleteClip, duplicateClip, insertPose, restKeys, sampleTrack, setKey } from "./clips";
import { Engine } from "./engine";
import { defaultMapping, normalizeClip, normalizePreset } from "./schema";
import type { Preset } from "./types";

const LIB = { assets: [], categories: [], collections: [] };
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 4);

describe("clip sampling", () => {
  const clip = normalizeClip({
    id: "c", durationMs: 1000, tracks: [{ componentId: "f", keys: [
      { t: 500, dy: 10, rotation: 40, easing: "linear" },
      { t: 1000, dy: 0, rotation: 0, easing: "linear", assetId: "down" },
    ] }],
  });
  const tr = clip.tracks[0];

  it("starts from rest, eases into keys, holds the last key", () => {
    expect(sampleTrack(tr, 0)).toMatchObject({ dy: 0, rotation: 0, scale: 1, opacity: 1 });
    near(sampleTrack(tr, 250).rotation, 20); // halfway from rest to the first key
    near(sampleTrack(tr, 500).dy, 10);
    near(sampleTrack(tr, 750).dy, 5);
    expect(sampleTrack(tr, 2000)).toMatchObject({ dy: 0, assetId: "down" });
  });

  it("image keys step (no blending) from their time on", () => {
    expect(sampleTrack(tr, 999).assetId).toBeUndefined();
    expect(sampleTrack(tr, 1000).assetId).toBe("down");
  });

  it("loops or clamps clip time", () => {
    expect(clipTime({ ...clip, loop: true }, 2500)).toBe(500);
    expect(clipTime(clip, 2500)).toBe(1000);
  });

  it("uses each key's easing", () => {
    const c = normalizeClip({ durationMs: 100, tracks: [{ componentId: "x", keys: [{ t: 100, dx: 100, easing: "ease-out" }] }] });
    expect(sampleTrack(c.tracks[0], 50).dx).toBeGreaterThan(50); // ease-out is ahead of linear at the midpoint
  });
});

function rig(): Preset {
  const p = normalizePreset({
    id: "p", name: "anim",
    components: [{ id: "hand" }, { id: "index", parentId: "hand" }, { id: "middle", parentId: "hand" }],
    clips: [
      { id: "tap-i", name: "Index tap", durationMs: 200, tracks: [{ componentId: "index", keys: [{ t: 100, dy: 8, easing: "linear" }, { t: 200, dy: 0, easing: "linear" }] }] },
      { id: "tap-m", name: "Middle tap", durationMs: 200, tracks: [{ componentId: "middle", keys: [{ t: 100, dy: 8, easing: "linear" }, { t: 200, dy: 0, easing: "linear" }] }] },
      { id: "wave", name: "Wave", durationMs: 400, loop: true, tracks: [{ componentId: "hand", keys: [{ t: 200, rotation: 20, easing: "linear" }, { t: 400, rotation: 0, easing: "linear" }] }] },
      { id: "breathe", name: "Breathe", durationMs: 1000, loop: true, idle: true, tracks: [{ componentId: "hand", keys: [{ t: 500, dy: -4, easing: "linear" }, { t: 1000, dy: 0, easing: "linear" }] }] },
      { id: "fist", name: "Fist", durationMs: 100, blend: "override", priority: 5, tracks: [{ componentId: "index", keys: [{ t: 100, rotation: 90, easing: "linear" }] }] },
      { id: "point", name: "Point", durationMs: 100, blend: "override", priority: 1, tracks: [{ componentId: "index", keys: [{ t: 100, rotation: -30, easing: "linear" }] }] },
    ],
  });
  p.mappings = [
    defaultMapping({ id: "m-i", clipId: "tap-i", behavior: "oneshot", duration: 0, transitionMs: 0, trigger: { type: "key", key: "KeyJ" } }),
    defaultMapping({ id: "m-m", clipId: "tap-m", behavior: "oneshot", duration: 0, transitionMs: 0, trigger: { type: "key", key: "KeyK" } }),
    defaultMapping({ id: "m-w", clipId: "wave", behavior: "hold", transitionMs: 0, trigger: { type: "combo", keys: ["ControlLeft", "KeyH"] } }),
  ];
  return p;
}
const start = (p: Preset) => { const e = new Engine(); e.setPreset(p, LIB, 0); return e; };

describe("clip playback", () => {
  it("idle clips always play (and loop) from the moment the view loads", () => {
    const e = start(rig());
    e.evaluate(500);
    near(e.clipDelta("hand")!.dy, -4);
    e.evaluate(1500);
    near(e.clipDelta("hand")!.dy, -4); // looped
    expect(e.busy(1500)).toBe(true);
  });

  it("one-shot clips play once for the clip length", () => {
    const e = start(rig());
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    e.handle({ type: "key", code: "KeyJ", down: false }, 10);
    e.evaluate(100); near(e.clipDelta("index")!.dy, 8);
    e.evaluate(300); expect(e.clipDelta("index")).toBeNull(); // finished
  });

  it("two keys play two finger animations at the same time", () => {
    const e = start(rig());
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    e.handle({ type: "key", code: "KeyK", down: true }, 50);
    e.evaluate(100);
    near(e.clipDelta("index")!.dy, 8);
    near(e.clipDelta("middle")!.dy, 4); // started 50 ms later, half way to its key
  });

  it("a held combo loops a clip while held; it stacks with the idle clip", () => {
    const e = start(rig());
    e.handle({ type: "key", code: "ControlLeft", down: true }, 0);
    e.handle({ type: "key", code: "KeyH", down: true }, 0);
    e.evaluate(600);
    const d = e.clipDelta("hand")!;
    near(d.rotation, 20); // wave at 200 ms of its loop
    near(d.dy, -3.2);     // + breathe at 600 ms (−4 → 0 between 500 and 1000)
    e.handle({ type: "key", code: "KeyH", down: false }, 650);
    e.evaluate(700);
    near(e.clipDelta("hand")!.rotation, 0);
  });

  it("fade in / out with the mapping's transition", () => {
    const p = rig();
    p.mappings[2].transitionMs = 200;
    const e = start(p);
    e.handle({ type: "key", code: "ControlLeft", down: true }, 0);
    e.handle({ type: "key", code: "KeyH", down: true }, 0);
    e.evaluate(100);
    near(e.clipDelta("hand")!.rotation, 10 * 0.5); // 10° at t=100, weight 0.5
    e.handle({ type: "key", code: "KeyH", down: false }, 200);
    e.evaluate(300);
    near(e.clipDelta("hand")!.rotation, 20 * 0.5); // frozen at its 200 ms frame, fading
    e.evaluate(450);
    near(e.clipDelta("hand")!.rotation, 0);
  });

  it("override clips: highest priority wins per part; add clips still stack", () => {
    const p = rig();
    p.mappings.push(
      defaultMapping({ clipId: "fist", trigger: { type: "key", key: "KeyF" }, transitionMs: 0 }),
      defaultMapping({ clipId: "point", trigger: { type: "key", key: "KeyP" }, transitionMs: 0 }),
    );
    const e = start(p);
    e.handle({ type: "key", code: "KeyP", down: true }, 0);
    e.handle({ type: "key", code: "KeyF", down: true }, 0);
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    e.evaluate(100);
    const d = e.clipDelta("index")!;
    near(d.rotation, 90); // fist (5) beats point (1)
    near(d.dy, 8);        // the additive tap still applies
  });

  it("clips coexist with mappings on the same part", () => {
    const p = rig();
    p.mappings.push(defaultMapping({ componentId: "index", trigger: { type: "key", key: "KeyJ" }, offsetX: 5, keepImage: true }));
    const e = start(p);
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    e.evaluate(100);
    expect(e.resolve("index", null, 100).base.offsetX).toBe(5);
    near(e.clipDelta("index")!.dy, 8);
  });

  it("device routing can trigger animations (hand moving to an anchor)", () => {
    const p = rig();
    p.hands = [{ id: "rh", name: "R", componentId: "hand", anchors: [{ id: "m", name: "m", on: "canvas", partId: null, pointId: null, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, { id: "k", name: "k", on: "canvas", partId: null, pointId: null, x: 100, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }], homeAnchorId: "m", rules: [], returnAfterMs: 0, returnDurationMs: 300, tieBreak: "latest" }];
    p.mappings = [defaultMapping({ clipId: "wave", behavior: "hold", transitionMs: 0, trigger: { type: "hand", handId: "rh", anchorId: "k", state: "moving" } })];
    p.clips = p.clips.filter((c) => !c.idle);
    const e = start(p);
    e.handle({ type: "hand", hand: "rh", anchor: "k" }, 0);
    for (let t = 0; t <= 200; t += 10) e.evaluate(t);
    expect(e.clipDelta("hand")).not.toBeNull(); // waving while travelling
    for (let t = 210; t <= 700; t += 10) e.evaluate(t);
    expect(e.clipDelta("hand")).toBeNull(); // arrived → stops
  });

  it("editor preview plays a clip in that engine only, or freezes at a time", () => {
    const e = start(rig());
    e.previewClip = { clipId: "tap-i", start: 0, at: 100 };
    e.evaluate(5000);
    near(e.clipDelta("index")!.dy, 8);
  });
});

describe("clip editing", () => {
  it("add, key, bake a pose (pose sequence), rest, duplicate, delete", () => {
    const p = rig();
    p.poses = [{ id: "curl", name: "Curl", entries: [{ componentId: "index", dx: 0, dy: 2, rotation: 60, scale: 1, assetId: null, keepImage: true }, { componentId: "middle", dx: 0, dy: 2, rotation: 60, scale: 1, assetId: null, keepImage: true }] }];
    const c = addClip(p, "Typing");
    setKey(c, "index", { t: 100, dy: 5 });
    setKey(c, "index", { t: 100, dy: 6 }); // replaces the key at the same time
    expect(c.tracks[0].keys).toHaveLength(1);
    expect(insertPose(p, c, "curl", 400)).toBe(2);
    restKeys(c, 800);
    expect(c.tracks.map((t) => t.keys.map((k) => k.t))).toEqual([[100, 400, 800], [400, 800]]);
    near(sampleTrack(c.tracks[0], 400).rotation, 60);
    const copy = duplicateClip(p, c.id)!;
    copy.tracks[0].keys[0].dy = 99;
    expect(c.tracks[0].keys[0].dy).toBe(6);
    p.mappings.push(defaultMapping({ clipId: c.id }));
    expect(deleteClip(p, c.id)).toBe(1);
  });
});
