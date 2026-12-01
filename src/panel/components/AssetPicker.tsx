import { useMemo, useState } from "react";
import { ImageOff, Search } from "lucide-react";
import { assetUrl } from "../../shared/renderer";
import type { Asset } from "../../shared/types";
import { artBase, useStore } from "../store";
import { Modal } from "./ui";

export function AssetThumb({ asset, size = 64 }: { asset: Asset | undefined; size?: number }) {
  const port = useStore((s) => s.port);
  if (!asset || !asset.files.length) {
    return <span className="thumb missing" style={{ width: size, height: size }}><ImageOff size={size / 3} /></span>;
  }
  const url = assetUrl(artBase(port), asset);
  if (asset.kind === "spritesheet") {
    return (
      <span className="thumb checker" style={{ width: size, height: size }}>
        <span style={{ width: "100%", height: "100%", backgroundImage: `url("${url}")`, backgroundSize: `${asset.cols * 100}% ${asset.rows * 100}%`, backgroundPosition: "0 0", backgroundRepeat: "no-repeat" }} />
      </span>
    );
  }
  return (
    <span className="thumb checker" style={{ width: size, height: size }}>
      <img src={url} alt={asset.name} loading="lazy" draggable={false} />
    </span>
  );
}

export function AssetPicker({ value, onChange, allowNone = true, noneLabel = "None" }: { value: string | null; onChange: (id: string | null) => void; allowNone?: boolean; noneLabel?: string }) {
  const library = useStore((s) => s.library);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const asset = library.assets.find((a) => a.id === value);
  const cats = useMemo(() => [...new Set(library.assets.map((a) => a.category).filter(Boolean))].sort(), [library]);
  const list = library.assets.filter(
    (a) => (!cat || a.category === cat) && (!q || `${a.name} ${a.category} ${a.collection}`.toLowerCase().includes(q.toLowerCase())),
  );
  return (
    <>
      <button type="button" className="asset-pick" onClick={() => setOpen(true)}>
        <AssetThumb asset={asset} size={36} />
        <span className="asset-pick-name">{value ? asset?.name ?? "Missing art!" : noneLabel}</span>
      </button>
      {open && (
        <Modal title="Choose artwork" wide onClose={() => setOpen(false)}>
          <div className="row gap">
            <span className="search"><Search size={15} /><input autoFocus placeholder="Search art…" value={q} onChange={(e) => setQ(e.target.value)} /></span>
            <select value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">All categories</option>
              {cats.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="pick-grid">
            {allowNone && (
              <button className={`pick-item ${value === null ? "sel" : ""}`} onClick={() => { onChange(null); setOpen(false); }}>
                <span className="thumb missing" style={{ width: 86, height: 86 }}><ImageOff size={26} /></span>
                <span>{noneLabel}</span>
              </button>
            )}
            {list.map((a) => (
              <button key={a.id} className={`pick-item ${a.id === value ? "sel" : ""}`} onClick={() => { onChange(a.id); setOpen(false); }}>
                <AssetThumb asset={a} size={86} />
                <span title={a.name}>{a.name}</span>
              </button>
            ))}
          </div>
          {!library.assets.length && <p className="hint">Your art library is empty. Import artwork on the Art Library page first.</p>}
        </Modal>
      )}
    </>
  );
}
