import { useState } from "react";
import { Download, Sparkles } from "lucide-react";
import { useStore } from "../store";
import { useUpdates } from "../updates";

/**
 * Top-of-page update banner: the one-time "check automatically?" question,
 * then "update available" / downloading / install failed. Hidden in
 * stream-safe mode so nothing about updates shows up during a stream.
 */
export function UpdateBanner() {
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const { phase, update, progress, error, dismissed, install, dismiss, checkNow } = useUpdates();
  const [notes, setNotes] = useState(false);
  if (!settings || settings.streamSafe) return null;

  if (settings.updateCheck === "ask") {
    return (
      <div className="banner info update-banner">
        <Sparkles size={16} />
        <span className="grow">Check for HandStage updates automatically? This contacts GitHub once a day (it sees your IP address and HandStage version, nothing else). You can change this in Settings.</span>
        <button className="btn small primary" onClick={() => { void patchSettings({ updateCheck: "on", lastUpdateCheck: Math.floor(Date.now() / 1000) }); void checkNow(); }}>Yes, check</button>
        <button className="btn small ghost" onClick={() => void patchSettings({ updateCheck: "off" })}>No thanks</button>
      </div>
    );
  }

  if (phase === "downloading") {
    return (
      <div className="banner info update-banner">
        <Download size={16} />
        <span className="grow">Updating to HandStage {update?.version}: {progress === null ? "downloading…" : `downloading ${Math.round(progress * 100)} %`}. HandStage will close and restart by itself.</span>
      </div>
    );
  }
  if (phase === "error" && update) {
    return (
      <div className="banner warn update-banner">
        <span className="grow">The update couldn't be installed: {error}. Your setup is unchanged.</span>
        <button className="btn small" onClick={() => void install()}>Try again</button>
        <button className="btn small ghost" onClick={dismiss}>Later</button>
      </div>
    );
  }
  if (phase !== "available" || !update || dismissed) return null;
  return (
    <div className="banner info update-banner col">
      <div className="row gap update-head">
        <Sparkles size={16} />
        <span className="grow"><b>HandStage {update.version} is available</b> (you have {update.currentVersion}). Updating takes a few seconds: a backup is made, the overlay closes briefly and HandStage restarts.</span>
        {update.body && <button className="btn small ghost" onClick={() => setNotes((n) => !n)}>{notes ? "Hide" : "What's new"}</button>}
        <button className="btn small primary" onClick={() => void install()}><Download size={14} /> Update now</button>
        <button className="btn small ghost" onClick={dismiss}>Later</button>
      </div>
      {notes && update.body && <div className="update-notes">{update.body}</div>}
    </div>
  );
}
