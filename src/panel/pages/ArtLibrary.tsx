import { useEffect, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Upload, Film, Search, Trash2, RefreshCw, FolderOpen, Plus, ImagePlus, X, Play, Pause, ChevronLeft, ChevronRight, CopyPlus } from "lucide-react";
import { api, errText } from "../api";
import { AssetThumb } from "../components/AssetPicker";
import { Card, ConfirmButton, Empty, Field, Modal, NumberInput, Select, Toggle } from "../components/ui";
import { artBase, useStore } from "../store";
import { assetUrl } from "../../shared/renderer";
import type { Asset, Library, Preset } from "../../shared/types";
import { componentOptions } from "../../shared/rig";
import { Split } from "../workspace";

const IMAGE_FILTER = [{ name: "Images", extensions: ["png", "webp", "gif", "svg", "jpg", "jpeg", "apng"] }];

export function usageOf(id: string, p: Preset): string[] {
  const out: string[] = [];
  for (const c of p.components) {
    if (c.assetId === id) out.push(`Idle art of “${c.name}”`);
    for (const b of c.bindings) if (b.assetId === id || b.releaseAssetId === id) out.push(`Binding of “${c.name}”`);
  }
  for (const m of p.mappings) {
    if (m.assetId === id) out.push(`Mapping “${m.name}”`);
    if (m.releaseAssetId === id) out.push(`Release art of “${m.name}”`);
  }
  for (const s of p.artSets) for (const [k, v] of Object.entries(s.swaps)) if (k === id || v === id) out.push(`Theme “${s.name}”`);
  return out;
}

export function ArtLibrary() {
  const { library, preset, toast, refresh, saveLibrary, editPreset } = useStore();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [coll, setColl] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [framesModal, setFramesModal] = useState(false);
  const [catModal, setCatModal] = useState(false);

  const cats = useMemo(() => [...new Set([...library.categories, ...library.assets.map((a) => a.category)].filter(Boolean))], [library]);
  const colls = useMemo(() => [...new Set([...library.collections, ...library.assets.map((a) => a.collection)].filter(Boolean))], [library]);
  const list = library.assets
    .filter((a) => (!cat || a.category === cat) && (!coll || a.collection === coll))
    .filter((a) => !q || `${a.name} ${a.category} ${a.collection}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.createdAt - a.createdAt || a.name.localeCompare(b.name));
  const current = library.assets.find((a) => a.id === sel[sel.length - 1]);

  const importFiles = async () => {
    const paths = await open({ multiple: true, filters: IMAGE_FILTER, title: "Import artwork" });
    if (!paths || !paths.length) return;
    const r = await api.importAssets(paths as string[], cat || undefined, coll || undefined);
    if (r.created.length) toast(`Imported ${r.created.length} image${r.created.length > 1 ? "s" : ""}`, "success");
    r.errors.forEach((e) => toast(e, "error"));
    await refresh();
    if (r.created.length) setSel([r.created[0].id]);
  };

  const updateAsset = (id: string, patch: Partial<Asset>) => {
    const lib: Library = { ...library, assets: library.assets.map((a) => (a.id === id ? { ...a, ...patch } : a)) };
    saveLibrary(lib);
  };

  const remove = async (ids: string[]) => {
    try {
      await api.deleteAssets(ids);
      setSel([]);
      await refresh();
      toast(`Deleted ${ids.length} asset${ids.length > 1 ? "s" : ""}`, "success");
    } catch (e) { toast(errText(e), "error"); }
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Art Library</h1>
          <p className="sub">Import your own PNG, WebP, GIF, SVG or JPG art — or drag files onto this window. Transparent PNGs work best.</p>
        </div>
        <div className="row gap">
          <button className="btn" onClick={() => api.openDataFolder("assets")}><FolderOpen size={16} /> Open folder</button>
          <button className="btn" onClick={() => setFramesModal(true)}><Film size={16} /> Import frame animation</button>
          <button className="btn primary" onClick={importFiles}><Upload size={16} /> Import images</button>
        </div>
      </div>

      <Split id="library" fill panes={[{ min: 360 }, { size: 340, min: 260, max: 900 }]}>
        <div className="col">
          <div className="toolbar">
            <span className="search"><Search size={15} /><input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} /></span>
            <select value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">All categories</option>
              {cats.map((c) => <option key={c}>{c}</option>)}
            </select>
            <select value={coll} onChange={(e) => setColl(e.target.value)}>
              <option value="">All collections</option>
              {colls.map((c) => <option key={c}>{c}</option>)}
            </select>
            <button className="btn ghost small" onClick={() => setCatModal(true)}>Manage categories</button>
            {sel.length > 1 && <ConfirmButton className="btn danger small" onConfirm={() => remove(sel)}><Trash2 size={14} /> Delete {sel.length}</ConfirmButton>}
          </div>

          {library.assets.length === 0 ? (
            <div className="dropzone" onClick={importFiles}>
              <ImagePlus size={40} />
              <strong>Drop your artwork here</strong>
              <span className="hint">or click to browse · PNG, WebP, GIF, SVG, JPG</span>
            </div>
          ) : list.length === 0 ? (
            <Empty title="No art matches your filters" />
          ) : (
            <div className="asset-grid">
              {list.map((a) => (
                <button
                  key={a.id}
                  className={`asset-card ${sel.includes(a.id) ? "sel" : ""}`}
                  onClick={(e) => setSel(e.ctrlKey || e.shiftKey ? (sel.includes(a.id) ? sel.filter((s) => s !== a.id) : [...sel, a.id]) : [a.id])}
                >
                  <AssetThumb asset={a} size={120} />
                  <span className="asset-name" title={a.name}>{a.name}</span>
                  <span className="asset-meta">{a.kind === "image" ? (a.files[0]?.split(".").pop() ?? "").toUpperCase() : a.kind === "frames" ? `${a.files.length} frames` : `sheet ${a.cols}×${a.rows}`} {a.category && `· ${a.category}`}</span>
                </button>
              ))}
              <button className="asset-card add" onClick={importFiles}><Plus size={28} /><span>Import</span></button>
            </div>
          )}
        </div>

        <div className="col detail">
          {current && preset ? (
            <AssetDetail key={current.id} asset={current} cats={cats} colls={colls} preset={preset} onChange={(p) => updateAsset(current.id, p)}
              onDelete={() => remove([current.id])}
              onReplace={async () => {
                const multi = current.kind === "frames";
                const paths = await open({ multiple: multi, filters: IMAGE_FILTER, title: "Replace artwork" });
                if (!paths || (Array.isArray(paths) && !paths.length)) return;
                try {
                  await api.replaceAssetFiles(current.id, Array.isArray(paths) ? paths : [paths]);
                  toast("Artwork replaced — every mapping using it updated live", "success");
                  await refresh();
                } catch (e) { toast(errText(e), "error"); }
              }}
              onAssign={(compId) => {
                editPreset((p) => {
                  const c = p.components.find((x) => x.id === compId);
                  if (c) c.assetId = current.id;
                });
                toast("Assigned as idle art", "success");
              }}
            />
          ) : (
            <Card><Empty icon={<ImagePlus size={30} />} title="Select an image">Click artwork to preview, rename, categorise and assign it. Ctrl+click to select several.</Empty></Card>
          )}
        </div>
      </Split>

      {framesModal && <FramesModal cats={cats} colls={colls} onClose={() => setFramesModal(false)} />}
      {catModal && <CategoriesModal library={library} onClose={() => setCatModal(false)} />}
    </div>
  );
}

function AnimatedPreview({ asset }: { asset: Asset }) {
  const port = useStore((s) => s.port);
  const [f, setF] = useState(0);
  const count = asset.kind === "frames" ? asset.files.length : asset.kind === "spritesheet" ? Math.min(asset.frameCount, asset.cols * asset.rows) : 1;
  useEffect(() => {
    if (count <= 1) return;
    const t = window.setInterval(() => setF((x) => (x + 1) % count), 1000 / Math.max(0.5, asset.fps));
    return () => clearInterval(t);
  }, [count, asset.fps]);
  const base = artBase(port);
  if (asset.kind === "spritesheet") {
    const col = f % asset.cols, row = Math.floor(f / asset.cols);
    return (
      <div className="big-thumb checker">
        <div style={{
          width: "100%", aspectRatio: `${asset.width / asset.cols || 1} / ${asset.height / asset.rows || 1}`,
          backgroundImage: `url("${assetUrl(base, asset)}")`, backgroundSize: `${asset.cols * 100}% ${asset.rows * 100}%`,
          backgroundPosition: `${asset.cols > 1 ? (col / (asset.cols - 1)) * 100 : 0}% ${asset.rows > 1 ? (row / (asset.rows - 1)) * 100 : 0}%`,
        }} />
      </div>
    );
  }
  return <div className="big-thumb checker"><img src={assetUrl(base, asset, asset.files[asset.kind === "frames" ? f : 0])} alt="" /></div>;
}

function AssetDetail({ asset, cats, colls, preset, onChange, onDelete, onReplace, onAssign }: {
  asset: Asset; cats: string[]; colls: string[]; preset: Preset; onChange: (p: Partial<Asset>) => void; onDelete: () => void; onReplace: () => void;
  onAssign: (componentId: string) => void;
}) {
  const [name, setName] = useState(asset.name);
  const [target, setTarget] = useState("");
  const used = usageOf(asset.id, preset);
  const layerOptions = componentOptions(preset.components);
  return (
    <Card title="Artwork">
      {asset.kind === "frames" ? <FrameEditor asset={asset} onChange={onChange} /> : <AnimatedPreview asset={asset} />}
      <div className="hint center">{asset.width || "?"} × {asset.height || "?"} px</div>
      <Field label="Name">
        <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== asset.name && onChange({ name: name.trim() })} />
      </Field>
      <div className="grid2">
        <Field label="Category">
          <input list="hs-cats" value={asset.category} onChange={(e) => onChange({ category: e.target.value })} placeholder="e.g. Left paw" />
          <datalist id="hs-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label="Collection">
          <input list="hs-colls" value={asset.collection} onChange={(e) => onChange({ collection: e.target.value })} placeholder="e.g. Winter outfit" />
          <datalist id="hs-colls">{colls.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
      </div>
      <Field label="Type">
        <Select value={asset.kind} onChange={(k) => onChange({ kind: k, frameCount: k === "spritesheet" ? asset.cols * asset.rows : asset.files.length })}
          options={[
            { value: "image", label: "Single image (GIF/WebP animate on their own)" },
            { value: "spritesheet", label: "Sprite sheet (grid of frames)" },
            ...(asset.files.length > 1 ? [{ value: "frames" as const, label: "Frame sequence" }] : []),
          ]} />
      </Field>
      {asset.kind === "spritesheet" && (
        <div className="grid3">
          <Field label="Columns"><NumberInput value={asset.cols} min={1} max={256} onChange={(v) => onChange({ cols: Math.round(v), frameCount: Math.round(v) * asset.rows })} /></Field>
          <Field label="Rows"><NumberInput value={asset.rows} min={1} max={256} onChange={(v) => onChange({ rows: Math.round(v), frameCount: asset.cols * Math.round(v) })} /></Field>
          <Field label="Frames"><NumberInput value={asset.frameCount} min={1} max={asset.cols * asset.rows} onChange={(v) => onChange({ frameCount: Math.round(v) })} /></Field>
        </div>
      )}
      {asset.kind !== "image" && (
        <div className="grid2">
          <Field label="Frames per second"><NumberInput value={asset.fps} min={0.5} max={120} step={0.5} onChange={(v) => onChange({ fps: v })} /></Field>
          <div className="field"><span className="field-label">&nbsp;</span><Toggle label="Loop" checked={asset.loop} onChange={(v) => onChange({ loop: v })} /></div>
        </div>
      )}
      <Field label="Use as idle art for…">
        <div className="row gap">
          <select value={target} onChange={(e) => setTarget(e.target.value)} className="grow">
            <option value="">Choose a component…</option>
            {layerOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <button className="btn small" disabled={!target} onClick={() => onAssign(target)}>Assign</button>
        </div>
      </Field>
      <div className="usage">
        <span className="field-label">Used in this preset</span>
        {used.length ? used.map((u, i) => <span key={i} className="hint">• {u}</span>) : <span className="hint">Not used yet</span>}
      </div>
      <div className="row gap mt">
        <button className="btn" onClick={onReplace}><RefreshCw size={14} /> Replace file{asset.kind === "frames" ? "s" : ""}</button>
        <ConfirmButton className="btn danger" onConfirm={onDelete} confirmText={used.length ? "In use! Click to delete" : "Click to confirm"}><Trash2 size={14} /> Delete</ConfirmButton>
      </div>
    </Card>
  );
}

function FramesModal({ cats, colls, onClose }: { cats: string[]; colls: string[]; onClose: () => void }) {
  const { toast, refresh } = useStore();
  const [paths, setPaths] = useState<string[]>([]);
  const [name, setName] = useState("New animation");
  const [fps, setFps] = useState(12);
  const [cat, setCat] = useState("");
  const [coll, setColl] = useState("");
  return (
    <Modal title="Import a frame animation" onClose={onClose}
      footer={<>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!paths.length} onClick={async () => {
          try {
            await api.importFrames(paths, name, cat, coll, fps);
            toast(`Imported “${name}” (${paths.length} frames)`, "success");
            await refresh();
            onClose();
          } catch (e) { toast(errText(e), "error"); }
        }}>Import {paths.length || ""} frames</button>
      </>}>
      <p className="hint">Pick every frame image at once. They are ordered by file name (frame1, frame2 … frame10).</p>
      <button className="btn" onClick={async () => {
        const p = await open({ multiple: true, filters: IMAGE_FILTER, title: "Choose frames" });
        if (p) setPaths(p as string[]);
      }}><Upload size={15} /> Choose frames…</button>
      {paths.length > 0 && <div className="hint mt">{paths.length} files selected</div>}
      <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="grid3">
        <Field label="FPS"><NumberInput value={fps} min={0.5} max={120} onChange={setFps} /></Field>
        <Field label="Category"><input list="hs-cats2" value={cat} onChange={(e) => setCat(e.target.value)} /><datalist id="hs-cats2">{cats.map((c) => <option key={c} value={c} />)}</datalist></Field>
        <Field label="Collection"><input list="hs-colls2" value={coll} onChange={(e) => setColl(e.target.value)} /><datalist id="hs-colls2">{colls.map((c) => <option key={c} value={c} />)}</datalist></Field>
      </div>
    </Modal>
  );
}

function CategoriesModal({ library, onClose }: { library: Library; onClose: () => void }) {
  const saveLibrary = useStore((s) => s.saveLibrary);
  const [nc, setNc] = useState("");
  const [ncol, setNcol] = useState("");
  const set = (patch: Partial<Library>) => saveLibrary({ ...library, ...patch });
  return (
    <Modal title="Categories & collections" onClose={onClose}>
      <p className="hint">Categories describe what an image is (Left paw, Mouse, Effects…). Collections group themes or outfits. Both are optional and fully yours.</p>
      <div className="grid2">
        <div>
          <span className="field-label">Categories</span>
          <div className="chip-list">
            {library.categories.map((c) => <span key={c} className="tag">{c}<button onClick={() => set({ categories: library.categories.filter((x) => x !== c) })}><X size={11} /></button></span>)}
          </div>
          <div className="row gap mt">
            <input placeholder="New category" value={nc} onChange={(e) => setNc(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && nc.trim()) { set({ categories: [...library.categories, nc.trim()] }); setNc(""); } }} />
            <button className="btn small" onClick={() => { if (nc.trim()) { set({ categories: [...library.categories, nc.trim()] }); setNc(""); } }}>Add</button>
          </div>
        </div>
        <div>
          <span className="field-label">Collections</span>
          <div className="chip-list">
            {library.collections.map((c) => <span key={c} className="tag">{c}<button onClick={() => set({ collections: library.collections.filter((x) => x !== c) })}><X size={11} /></button></span>)}
          </div>
          <div className="row gap mt">
            <input placeholder="New collection" value={ncol} onChange={(e) => setNcol(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && ncol.trim()) { set({ collections: [...library.collections, ncol.trim()] }); setNcol(""); } }} />
            <button className="btn small" onClick={() => { if (ncol.trim()) { set({ collections: [...library.collections, ncol.trim()] }); setNcol(""); } }}>Add</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Frame sequence editor: play/scrub, reorder, duplicate (hold longer) and remove frames. */
function FrameEditor({ asset, onChange }: { asset: Asset; onChange: (p: Partial<Asset>) => void }) {
  const port = useStore((s) => s.port);
  const [sel, setSel] = useState(0);
  const [playing, setPlaying] = useState(true);
  const files = asset.files;
  const n = files.length;
  useEffect(() => {
    if (!playing || n <= 1) return;
    const t = window.setInterval(() => setSel((x) => (x + 1) % n), 1000 / Math.max(0.5, asset.fps));
    return () => clearInterval(t);
  }, [playing, n, asset.fps]);
  const i = Math.min(sel, n - 1);
  const set = (next: string[], focus: number) => { onChange({ files: next, frameCount: next.length }); setSel(focus); setPlaying(false); };
  const move = (d: number) => { const j = i + d; if (j < 0 || j >= n) return; const f = [...files]; [f[i], f[j]] = [f[j], f[i]]; set(f, j); };
  const base = artBase(port);
  return (
    <div className="frame-editor">
      <div className="big-thumb checker"><img src={assetUrl(base, asset, files[i])} alt="" /></div>
      <div className="row gap">
        <button className="icon-btn small" title={playing ? "Pause" : "Play"} onClick={() => setPlaying((p) => !p)}>{playing ? <Pause size={15} /> : <Play size={15} />}</button>
        <input type="range" className="grow" min={0} max={n - 1} value={i} onChange={(e) => { setPlaying(false); setSel(+e.target.value); }} />
        <span className="hint">{i + 1}/{n}</span>
      </div>
      <div className="frame-strip">
        {files.map((f, k) => (
          <button key={k} className={`frame-cell checker ${k === i ? "sel" : ""}`} onClick={() => { setPlaying(false); setSel(k); }} title={`Frame ${k + 1}`}>
            <img src={assetUrl(base, asset, f)} alt="" loading="lazy" />
            <span>{k + 1}</span>
          </button>
        ))}
      </div>
      <div className="row tight">
        <button className="icon-btn small" title="Move earlier" disabled={i === 0} onClick={() => move(-1)}><ChevronLeft size={15} /></button>
        <button className="icon-btn small" title="Move later" disabled={i === n - 1} onClick={() => move(1)}><ChevronRight size={15} /></button>
        <button className="icon-btn small" title="Duplicate frame (holds it twice as long)" onClick={() => { const f = [...files]; f.splice(i + 1, 0, files[i]); set(f, i + 1); }}><CopyPlus size={15} /></button>
        <button className="icon-btn small" title="Remove frame" disabled={n <= 1} onClick={() => { const f = files.filter((_, k) => k !== i); set(f, Math.max(0, i - 1)); }}><Trash2 size={15} /></button>
        <span className="grow" />
        <button className="btn small ghost" title="Reverse order" onClick={() => set([...files].reverse(), 0)}>Reverse</button>
        <button className="btn small ghost" title="Append reversed frames for a ping-pong loop" disabled={n < 3} onClick={() => set([...files, ...files.slice(1, -1).reverse()], 0)}>Ping-pong</button>
      </div>
    </div>
  );
}
