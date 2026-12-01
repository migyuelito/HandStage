import { useState } from "react";
import { Plus, Copy, Trash2, Pencil, Check, X, Hand } from "lucide-react";
import { addHandTemplate, applyPoseToLayout, capturePose, deletePose, duplicatePose, restoreHome, updatePose } from "../../shared/poses";
import { componentPath, indexRig } from "../../shared/rig";
import type { Preset } from "../../shared/types";
import { useStore } from "../store";
import { AssetPicker } from "./AssetPicker";
import { Card, ConfirmButton, Empty, Modal, NumberInput, Toggle } from "./ui";

/**
 * Pose editor (inside the Rig Editor). Poses are captured from the canvas:
 * arrange parts, "Save as pose", and the rig returns to home. Every change
 * goes through `commit` so it can be undone.
 */
export function PoseEditor({ commit, editing, setEditing }: { commit: (fn: (p: Preset) => void) => void; editing: string | null; setEditing: (id: string | null) => void }) {
  const { preset, editPreset, setPage } = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const [handModal, setHandModal] = useState(false);
  if (!preset) return null;
  const idx = indexRig(preset.components);
  const moved = preset.components.filter((c) => c.x !== c.home.x || c.y !== c.home.y || c.rotation !== c.home.rotation || c.scaleX !== c.home.scaleX).length;
  const usedBy = (id: string) => preset.mappings.filter((m) => m.poseId === id).length;

  return (
    <Card title="Poses" actions={<button className="btn small" title="Add a hand made of a palm and chained finger joints" onClick={() => setHandModal(true)}><Hand size={14} /> Hand template</button>}>
      {editing ? (
        <div className="banner info small col">
          <strong>Editing “{preset.poses.find((p) => p.id === editing)?.name}”</strong>
          <span>Move, rotate or scale parts on the canvas, then save.</span>
          <div className="row gap mt">
            <button className="btn small primary" onClick={() => { commit((p) => { updatePose(p, editing); }); setEditing(null); }}><Check size={14} /> Save pose</button>
            <button className="btn small" onClick={() => { commit((p) => restoreHome(p)); setEditing(null); }}><X size={14} /> Cancel</button>
          </div>
        </div>
      ) : (
        <>
          <p className="hint">Arrange parts on the canvas (curl fingers, tilt the palm), then save. A pose stores how parts differ from their <b>home</b> pose, and the rig snaps back. Map keys to poses in Input Mapping.</p>
          <button className="btn small" disabled={!moved} title={moved ? "" : "Move some parts away from home first"}
            onClick={() => commit((p) => { capturePose(p, `Pose ${p.poses.length + 1}`); })}>
            <Plus size={14} /> Save current layout as pose {moved ? `(${moved} part${moved > 1 ? "s" : ""} moved)` : ""}
          </button>
        </>
      )}
      {preset.poses.length === 0 && !editing && <Empty title="No poses yet" />}
      <div className="pose-list">
        {preset.poses.map((pose) => (
          <div key={pose.id} className={`pose-item ${editing === pose.id ? "editing" : ""}`}>
            <div className="row gap">
              <input className="grow pose-name" value={pose.name} onChange={(e) => editPreset((p) => { p.poses.find((x) => x.id === pose.id)!.name = e.target.value; })} />
              <button className="icon-btn small" title="Edit on canvas" disabled={!!editing} onClick={() => { commit((p) => { applyPoseToLayout(p, pose.id); }); setEditing(pose.id); }}><Pencil size={14} /></button>
              <button className="icon-btn small" title="Duplicate" onClick={() => commit((p) => { duplicatePose(p, pose.id); })}><Copy size={14} /></button>
              <ConfirmButton className="icon-btn small" confirmText={usedBy(pose.id) ? `+${usedBy(pose.id)} mapping(s)?` : "Delete?"} onConfirm={() => commit((p) => { deletePose(p, pose.id); })}><Trash2 size={14} /></ConfirmButton>
            </div>
            <button className="pose-summary" onClick={() => setOpen(open === pose.id ? null : pose.id)}>
              {pose.entries.length} part{pose.entries.length === 1 ? "" : "s"} · {usedBy(pose.id) ? `used by ${usedBy(pose.id)} mapping(s)` : "not mapped yet"} {open === pose.id ? "▴" : "▾"}
            </button>
            {open === pose.id && (
              <div className="pose-entries">
                {pose.entries.map((e, i) => {
                  const set = (fn: (x: typeof e) => void) => editPreset((p) => { fn(p.poses.find((x) => x.id === pose.id)!.entries[i]); });
                  return (
                    <div key={e.componentId} className="pose-entry">
                      <strong className="hint">{idx.byId.has(e.componentId) ? componentPath(idx, e.componentId) : "Missing part!"}</strong>
                      <div className="grid4">
                        <NumberInput value={+e.dx.toFixed(2)} onChange={(v) => set((x) => { x.dx = v; })} />
                        <NumberInput value={+e.dy.toFixed(2)} onChange={(v) => set((x) => { x.dy = v; })} />
                        <NumberInput value={+e.rotation.toFixed(2)} suffix="°" onChange={(v) => set((x) => { x.rotation = v; })} />
                        <NumberInput value={+e.scale.toFixed(3)} step={0.05} min={0.01} onChange={(v) => set((x) => { x.scale = v; })} />
                      </div>
                      <Toggle label="Keep the part's art" checked={e.keepImage} onChange={(v) => set((x) => { x.keepImage = v; })} />
                      {!e.keepImage && <AssetPicker value={e.assetId} noneLabel="Hide part" onChange={(id) => set((x) => { x.assetId = id; })} />}
                      <button className="btn small ghost" onClick={() => editPreset((p) => { p.poses.find((x) => x.id === pose.id)!.entries.splice(i, 1); })}>Remove from pose</button>
                    </div>
                  );
                })}
                <button className="btn small" onClick={() => setPage("mapping")}>Map a key to this pose…</button>
              </div>
            )}
          </div>
        ))}
      </div>
      {handModal && <HandTemplateModal onClose={() => setHandModal(false)} onCreate={(fingers, joints) => { commit((p) => { addHandTemplate(p, { fingers, joints }); }); setHandModal(false); }} />}
    </Card>
  );
}

function HandTemplateModal({ onClose, onCreate }: { onClose: () => void; onCreate: (fingers: number, joints: number) => void }) {
  const [fingers, setFingers] = useState(5);
  const [joints, setJoints] = useState(3);
  return (
    <Modal title="Add a hand template" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => onCreate(fingers, joints)}>Add hand</button></>}>
      <p className="hint">Creates a hand group with a palm and fingers made of chained joints. Each joint rotates around its base and attaches to the tip of the one before it, so bending one joint swings the rest of the finger. Parts start without artwork — assign yours to each part. Using a single hand image instead is fine too; this is optional.</p>
      <div className="grid2">
        <label className="field"><span className="field-label">Fingers</span><NumberInput value={fingers} min={1} max={5} onChange={(v) => setFingers(Math.round(v))} /></label>
        <label className="field"><span className="field-label">Joints per finger</span><NumberInput value={joints} min={1} max={4} onChange={(v) => setJoints(Math.round(v))} /></label>
      </div>
    </Modal>
  );
}
