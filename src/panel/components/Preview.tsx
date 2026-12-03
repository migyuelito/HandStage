import { useCallback, useEffect, useRef } from "react";
import { useCanvasTools } from "./CanvasTools";
import { injectRendererCss, Renderer } from "../../shared/renderer";
import { artBase, onLiveInput, useStore } from "../store";

injectRendererCss();

interface Props {
  /** Feed real input from the app (default true). */
  live?: boolean;
  checker?: boolean;
  className?: string;
  onRenderer?: (r: Renderer | null) => void;
  /** Pixel ruler, crosshair and live canvas coordinates (default on). */
  tools?: boolean;
  children?: React.ReactNode;
}

/** The exact same renderer OBS uses, embedded in the control panel. */
export function Preview({ live = true, checker = true, className = "", onRenderer, tools = true, children }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const rRef = useRef<Renderer | null>(null);
  const preset = useStore((s) => s.preset);
  const library = useStore((s) => s.library);
  const settings = useStore((s) => s.settings);
  const port = useStore((s) => s.port);
  const screen = useStore((s) => s.screen);
  const toast = useStore((s) => s.toast);

  useEffect(() => {
    if (!host.current || !port) return;
    const r = new Renderer(host.current, {
      artBase: artBase(port),
      preview: true,
      onMissingAsset: (id) => console.warn("missing asset", id),
    });
    rRef.current = r;
    if (import.meta.env.DEV) (window as any).__hsPreview = r; // dev-only: lets tests drive the latest preview
    onRenderer?.(r);
    return () => {
      r.destroy();
      rRef.current = null;
      onRenderer?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [port]);

  useEffect(() => {
    if (!rRef.current || !preset || !settings) return;
    rRef.current.setConfig(preset, library, {
      overlayVisible: true,
      animationsEnabled: settings.animationsEnabled,
      trackingPaused: settings.trackingPaused,
      keyboardEnabled: settings.keyboardEnabled,
      mouseButtonsEnabled: settings.mouseButtonsEnabled,
      mouseMoveEnabled: settings.mouseMoveEnabled,
      scrollEnabled: settings.scrollEnabled,
      privacyMode: settings.privacyMode,
    }, screen);
  }, [preset, library, settings, screen, port]);

  useEffect(() => {
    if (!live) return;
    return onLiveInput((ev) => rRef.current?.input(ev));
  }, [live]);

  const stage = useCallback(() => rRef.current?.stage ?? null, []);
  const ct = useCanvasTools(root, stage, tools && preset ? preset.canvas : null);

  void toast;
  return (
    <div ref={root} className={`preview ${checker ? "checker" : ""} ${tools && ct.ruler ? "with-ruler" : ""} ${className}`} {...(tools ? ct.handlers : {})}>
      <div className="preview-host" ref={host} />
      {children}
      {tools && ct.overlay}
    </div>
  );
}
