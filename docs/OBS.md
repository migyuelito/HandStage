# Using HandStage in OBS Studio

HandStage hosts a transparent overlay page on your own PC (`http://127.0.0.1:47913/overlay?token=…`). OBS displays it with a **Browser Source**. No internet connection is used.

## Add the overlay

1. In HandStage, open **OBS Setup** and click **Copy** next to the URL.
2. In OBS, under **Sources**, click **+ → Browser** and name it e.g. "HandStage".
3. Untick **Local file** and paste the URL into **URL**.
4. Set **Width × Height** to your canvas size (shown on the OBS Setup page; 1000 × 560 for the sample preset).
5. Leave **Custom CSS** at its default. The page background is already transparent.
6. Click **OK**, then move, scale, or crop the source like any other.

**Check:** the OBS Setup page shows "1 overlay connected" once OBS has loaded it.

## How it behaves

- **Live changes**: preset, art set, visibility, layout, and artwork changes appear immediately, with no refresh needed.
- **Resizing**: the overlay keeps its aspect ratio and scales to fit the Browser Source size. Use the canvas size for pixel-perfect output.
- **Reconnects**: if HandStage restarts, the overlay reconnects automatically within a few seconds. While disconnected it keeps showing the rig at rest: held keys are released so nothing stays "pressed" on stream.
- **Stream-safe mode** (top bar, tray or hotkey) locks editing during a stream; hotkeys, views, presets and emergency stop still work.
- **Tested with** OBS Studio 33.0.3 (Windows 11): transparency, live input, hide/show, preset and view switching, reconnect.
- **Only the tracker** is rendered, never menus, settings, or the file browser.
- **Hiding**: use the Dashboard toggle or Ctrl+Shift+F9, or the OBS eye icon.

## Security of the URL

The token in the URL stops other programs on your PC from reading your input stream. Treat it like a stream key: don't show it on stream. If it leaks, click **New token** on the OBS Setup page and paste the new URL into OBS.

## Multiple scenes / sources

You can add the same URL as several Browser Sources (e.g. in different scenes). Each one connects independently.

## Debugging

Add `&debug` to the URL (or click **Test in browser**) to see connection status messages in the page.
