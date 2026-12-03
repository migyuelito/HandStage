# Troubleshooting

Start with **Settings → Diagnostics**. It shows the hook status, the server port, connected overlays, preset problems (missing art, deleted targets), and a recent event log. **Copy report** copies it without personal paths.

## Nothing reacts to my keys / mouse
- Check the top bar: it should say **Tracking live**. If it says *paused*, click **Resume tracking** (or press Ctrl+Shift+F10).
- The **Dashboard quick toggles** may have keyboard or mouse tracking turned off, or **Privacy mode** may be on (mapped keys then become anonymous).
- Only keys used by a mapping are tracked by identity. Check **Input Mapping**, and that the mapping is **On** and limited to the right **Art set**.
- **Elevated game**: if the game runs as Administrator, run HandStage as Administrator too.
- **Anti-cheat** may block global hooks; there is no workaround.
- *Input hooks offline* in Diagnostics means Windows refused the hook. Restart HandStage; if it persists, check security software.

## Keys "stick" (art stays pressed)
HandStage re-checks held keys with Windows every 250 ms and releases any whose key-up was swallowed (lock screen, UAC prompts, switching into elevated windows). For an immediate fix, use **Dashboard → Reset states**, or the **Reset visual states** hotkey action.

## OBS shows nothing
See [OBS.md](OBS.md) and the **OBS Setup → Troubleshooting** panel. In short: copy the URL again, check "overlay connected", refresh the source's cache, and make sure the preset has visible components with art (Rig Editor).

## Background not transparent in OBS
Reset the Browser Source's Custom CSS to OBS's default, and make sure it's a Browser source rather than Window Capture.

## "Port was busy"
Another app uses port 47913. HandStage picked the next free port for this session (shown on OBS Setup). Set a fixed free port in **Settings → Overlay server**, restart HandStage, and update the OBS URL.

## An image shows as "Missing art"
The image was deleted from the library or its file is gone. Re-import it and pick it again, or open **Settings → Diagnostics** to see which mapping or component references it.

## Corrupted configuration
If a settings or preset file can't be read, HandStage moves it aside (`*.corrupt-<time>.json`), loads defaults, and logs an error in Diagnostics. Recover with **Settings → Restore backup…**. Automatic backups of the last 5 launches are kept in `%APPDATA%\com.handstage.app\backups\`. **Reset to defaults** also makes a backup first.

## The app won't start / is blocked
Windows **Smart App Control** blocks unsigned apps. Turn it off (Windows Security → App & browser control), or sign the build. SmartScreen warnings can be bypassed with **More info → Run anyway**.

## Two copies?
Only one instance runs; launching again just focuses the existing window. Use the tray icon to show it.

## Updates

- **"Couldn't check for updates"**: you're offline, or GitHub is unreachable. HandStage works normally; try again later or download the installer from the Releases page.
- **"The update couldn't be installed"**: nothing was changed. A failed signature check also lands here, and it means the download was not a genuine HandStage release, so it is refused. Try again, or install from the Releases page by hand.
- **No update banner**: it's hidden in stream-safe mode, after "Later" (until the next start), and when automatic checks are off. **Settings → Updates → Check for updates** always works.
- A backup named `handstage-before-update-….zip` is made in the backups folder (Settings → Open data folder) before every in-app update.
