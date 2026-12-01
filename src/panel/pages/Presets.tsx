import { useMemo, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { Plus, Copy, Trash2, Download, Upload, Check, Palette, ArrowRight } from "lucide-react";
import { api, errText } from "../api";
import { AssetPicker, AssetThumb } from "../components/AssetPicker";
import { Card, ConfirmButton, Empty, Toggle } from "../components/ui";
import { useStore } from "../store";
import { uid } from "../../shared/schema";

export function PresetsPage() {
  const { presets, preset, toast, refresh, editPreset, library, action } = useStore();
  const [newName, setNewName] = useState("");
  const [includeArt, setIncludeArt] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [artSetSel, setArtSetSel] = useState<string | null>(null);

  const usedAssets = useMemo(() => {
    const ids = new Set<string>();
    preset?.elements.forEach((e) => e.layers.forEach((l) => l.assetId && ids.add(l.assetId)));
    preset?.mappings.forEach((m) => { if (m.assetId) ids.add(m.assetId); if (m.releaseAssetId) ids.add(m.releaseAssetId); });
    return [...ids];
  }, [preset]);

  if (!preset) return null;
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) toast(ok, "success"); await refresh(); } catch (e) { toast(errText(e), "error"); }
  };
  const artSet = preset.artSets.find((a) => a.id === (artSetSel ?? preset.activeArtSetId)) ?? preset.artSets[0];

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Presets</h1>
          <p className="sub">A preset holds a complete setup: artwork assignments, mappings, layers, layout, animation and canvas size. Switch live — OBS updates instantly.</p>
        </div>
        <div className="row gap">
          <button className="btn" onClick={async () => {
            const path = await open({ multiple: false, filters: [{ name: "HandStage preset", extensions: ["hspreset", "zip", "json"] }] });
            if (path) run(async () => { const r = await api.importPreset(path as string); toast(`Imported “${r.name}” with ${r.assetsAdded} new image(s)`, "success"); });
          }}><Upload size={16} /> Import</button>
        </div>
      </div>

      <div className="presets-layout">
        <Card title="Your presets">
          <div className="preset-list">
            {presets.map((p) => (
              <div key={p.id} className={`preset-row ${p.id === preset.id ? "active" : ""}`}>
                {renaming === p.id ? (
                  <input autoFocus className="grow" value={renameText} onChange={(e) => setRenameText(e.target.value)}
                    onBlur={() => setRenaming(null)}
                    onKeyDown={async (e) => {
                      if (e.key === "Escape") setRenaming(null);
                      if (e.key === "Enter" && renameText.trim()) {
                        setRenaming(null);
                        if (p.id === preset.id) editPreset((x) => { x.name = renameText.trim(); }, { immediate: true });
                        else run(async () => { const full: any = await api.getPreset(p.id); full.name = renameText.trim(); await api.savePreset(full); });
                      }
                    }} />
                ) : (
                  <span className="grow preset-name" onDoubleClick={() => { setRenaming(p.id); setRenameText(p.name); }} title="Double-click to rename">{p.name}</span>
                )}
                {p.id === preset.id ? <span className="tag on"><Check size={12} /> Active</span> : <button className="btn small primary" onClick={() => run(() => api.setActivePreset(p.id))}>Activate</button>}
                <button className="icon-btn small" title="Rename" onClick={() => { setRenaming(p.id); setRenameText(p.name); }}>✎</button>
                <button className="icon-btn small" title="Duplicate" onClick={() => run(() => api.createPreset(`${p.name} copy`, p.id), "Preset duplicated")}><Copy size={14} /></button>
                <button className="icon-btn small" title="Export" onClick={async () => {
                  const dest = await save({ defaultPath: `${p.name.replace(/[^\w\- ]+/g, "")}.hspreset`, filters: [{ name: "HandStage preset", extensions: ["hspreset"] }] });
                  if (dest) run(() => api.exportPreset(p.id, dest, includeArt), `Exported to ${dest}`);
                }}><Download size={14} /></button>
                <ConfirmButton className="icon-btn small" confirmText="Delete?" onConfirm={() => run(() => api.deletePreset(p.id), "Preset deleted (a copy was kept in backups)")}><Trash2 size={14} /></ConfirmButton>
              </div>
            ))}
          </div>
          <div className="row gap mt">
            <input className="grow" placeholder="New preset name" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <button className="btn" disabled={!newName.trim()} onClick={() => run(async () => { await api.createPreset(newName.trim()); setNewName(""); }, "Preset created")}><Plus size={14} /> Blank</button>
            <button className="btn" disabled={!newName.trim()} onClick={() => run(async () => { await api.createPreset(newName.trim(), preset.id); setNewName(""); }, "Preset created")}><Copy size={14} /> From current</button>
          </div>
          <Toggle label="Include artwork when exporting" hint="Packs every referenced image into the .hspreset file so others can use it directly." checked={includeArt} onChange={setIncludeArt} />
        </Card>

        <Card title={<><Palette size={16} /> Themes <span className="hint">— complete alternate artwork for “{preset.name}”</span></>}
          actions={<button className="btn small" onClick={() => { const id = uid(); editPreset((p) => { p.artSets.push({ id, name: `Theme ${p.artSets.length + 1}`, swaps: {} }); }); setArtSetSel(id); }}><Plus size={14} /> New theme</button>}>
          <p className="hint">A theme swaps any images — hands, mouse, keyboard, effects — without touching your mappings: “when the Day left paw would show, show the Night left paw instead”. Switch themes live from the Dashboard or a hotkey (Hotkeys → Next theme / Switch to theme).</p>
          <div className="chip-toggles">
            {preset.artSets.map((a) => (
              <button key={a.id} className={`chip-toggle ${a.id === artSet.id ? "on" : ""}`} onClick={() => setArtSetSel(a.id)}>
                {a.name}{a.id === preset.activeArtSetId && " ●"}
              </button>
            ))}
          </div>
          {artSet && (
            <div className="artset-edit">
              <div className="row gap">
                <input className="grow" value={artSet.name} onChange={(e) => editPreset((p) => { p.artSets.find((a) => a.id === artSet.id)!.name = e.target.value; })} />
                {artSet.id !== preset.activeArtSetId && <button className="btn small primary" onClick={() => action("switchArtSet", artSet.id)}>Use now</button>}
                {preset.artSets.length > 1 && <ConfirmButton className="btn small danger" confirmText="Delete?" onConfirm={() => { editPreset((p) => { p.artSets = p.artSets.filter((a) => a.id !== artSet.id); if (p.activeArtSetId === artSet.id) p.activeArtSetId = p.artSets[0].id; }); setArtSetSel(null); }}><Trash2 size={14} /></ConfirmButton>}
              </div>
              {usedAssets.length === 0 ? <Empty title="No artwork used in this preset yet" /> : (
                <div className="swap-list">
                  {usedAssets.map((id) => {
                    const a = library.assets.find((x) => x.id === id);
                    return (
                      <div key={id} className="swap-row">
                        <AssetThumb asset={a} size={44} />
                        <span className="swap-name">{a?.name ?? "Missing art"}</span>
                        <ArrowRight size={16} className="muted" />
                        <AssetPicker value={artSet.swaps[id] ?? null} noneLabel="(same image)"
                          onChange={(v) => editPreset((p) => { const s = p.artSets.find((x) => x.id === artSet.id)!; if (v) s.swaps[id] = v; else delete s.swaps[id]; })} />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
