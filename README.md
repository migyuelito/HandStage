<div align="center">

<img src="src-tauri/icons/128x128.png" width="96" alt="HandStage icon" />

# HandStage

### Your keyboard, mouse and drawing tablet, animated with your own art, live in OBS.

A lightweight Windows app for VTubers that shows your **hands at work** in a transparent overlay: paws on keys, a hand gliding to the mouse, a stylus following your pen. It works with **any art style**, because the art is yours.

[![Download](https://img.shields.io/badge/Download-v1.1.0-8b7cf6?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/migyuelito/HandStage/releases/latest)
&nbsp;
![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?style=for-the-badge&logo=windows11&logoColor=white)
&nbsp;
![OBS](https://img.shields.io/badge/OBS-Browser%20Source-302E31?style=for-the-badge&logo=obsstudio&logoColor=white)

![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-backend-000000?logo=rust&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![Local only](https://img.shields.io/badge/runs-local%20only-2ea44f)
![No telemetry](https://img.shields.io/badge/telemetry-none-2ea44f)

**New in 1.1.0:** folders in Input Mapping, an Animation Travel Lock so paws arrive before they press, and a pixel ruler with live coordinates on every canvas. See the **[Changelog](CHANGELOG.md)**.

<br/>

<img src="docs/images/overlay-typing.jpg" width="49%" alt="Paws typing on a keyboard and resting on a mouse" />
<img src="docs/images/overlay-drawing.jpg" width="49%" alt="A paw drawing with a stylus on a tablet" />

<sub>The overlay as OBS sees it (shown here on a dark background; the real one is transparent). Left: the built-in <b>Sample Paws</b> while typing. Right: a rig from <b>Rig Editor → Tablet…</b> while drawing.</sub>

</div>

---

## ✨ What it does

HandStage watches your input **globally**, even while a game, Photoshop or Krita has focus. It then animates *your* artwork in an overlay that OBS captures as a **Browser Source**. Paws, human hands, robot claws, tentacles or a floating keyboard all work: you import the images and decide what every input shows.

It sits next to your VTuber model and needs no webcam, no face tracking, and no changes to your model software.

<table>
<tr>
<td width="50%" valign="top">

### ⌨️ Keyboard & mouse
- Keys, combos, key groups, any-key, mouse buttons (incl. side buttons), scroll and cursor movement
- **Layered states**: W + A + Shift + click shows exactly that combination
- Build a keyboard **key by key** or keep one image; generated mouse rigs with buttons, wheel and lighting

</td>
<td width="50%" valign="top">

### ✍️ Drawing tablets
- Pen **hover, touch, pressure, tilt**, side button, eraser and tablet buttons
- A stylus that **follows your pen**, leans with its tilt and dips with pressure
- **Pen grip poses**, and hands that travel to the tablet when you pick up the pen

</td>
</tr>
<tr>
<td valign="top">

### 🦴 Real rigs, not just sprites
- Parts in a tree (**hand → finger → joint**), each with its own pivot, rotation and scale
- **Poses** ("index finger pressing") and several fingers at once
- **Hands that move between devices**: zones, anchors, rules, smooth travel

</td>
<td valign="top">

### 🎬 Animation
- **Keyframe timeline** with easing, opacity and image swaps
- Idle loops (breathing, bobbing), one-shots, holds and toggles
- Frame sequences, sprite sheets, GIF/WebP, and transitions with bounce

</td>
</tr>
<tr>
<td valign="top">

### 🔴 Made for going live
- **OBS updates instantly**: no refreshes, ever
- **Multiple views** (top-down, front-facing…), **themes** (Day/Night/outfits), **presets**
- **Stream-safe mode**, tray controls, global hotkeys and an **emergency stop**

</td>
<td valign="top">

### 🔒 Private by design
- **Not a keylogger**: no typed text, no history, nothing saved
- Only the keys your rig uses are identified; everything else is anonymous
- Local only (`127.0.0.1` + private token), no accounts, no telemetry

</td>
</tr>
</table>

<div align="center">
<img src="docs/images/panel-rig-editor.jpg" width="85%" alt="The HandStage control panel showing the Rig Editor" />
<br/><sub>The control panel: Rig Editor with the component tree and live canvas.</sub>
</div>

---

## 📥 Installation

### Option A: download the installer (recommended)

1. Go to **[Releases](https://github.com/migyuelito/HandStage/releases/latest)** and download **`HandStage_1.1.0_x64-setup.exe`**.
2. Run it. It installs for your user only (**no admin rights needed**) and adds a Start-menu shortcut and an uninstaller.
3. Start **HandStage** from the Start menu. A tray icon appears; closing the window keeps it running in the tray.

> [!NOTE]
> The installer isn't code-signed yet. If Windows says **"Windows protected your PC"**, click **More info → Run anyway**.
> **Smart App Control** blocks unsigned apps entirely. Turn it off in *Windows Security → App & browser control* if needed.

<details>
<summary><b>Other download formats</b></summary>

| File | Use |
|---|---|
| `HandStage_1.1.0_x64-setup.exe` | **Recommended.** Per-user installer, no admin. |
| `HandStage_1.1.0_x64_en-US.msi` | MSI for managed / IT installs. |

Requires Windows 10 or 11 (64-bit). WebView2 is already part of Windows.
</details>

### Updating from an older version

From 1.2.0 on, HandStage can update itself: a banner offers new versions (or use **Settings → Updates → Check for updates**), and **Update now** makes a backup, installs and restarts in a few seconds. Updates are signature-checked and never install without your click.

To update an older version (1.1.0 or earlier) by hand:

Download the new **`HandStage_x.y.z_x64-setup.exe`** from **[Releases](https://github.com/migyuelito/HandStage/releases/latest)** and run it. There's no need to uninstall first.

- If HandStage is running, quit it first: right-click the tray icon → **Quit HandStage**. Closing the window only hides it to the tray.
- The installer replaces the app in place. Your presets, art library, settings and hotkeys live in your user data folder, not the install folder, so they're kept. Older presets are upgraded automatically when they open.
- Your OBS Browser Source keeps working: the port and token don't change.
- Tip: **Settings → Back up everything** before a big update, in case you want to go back.

### Option B: build it from source

<details>
<summary><b>Show build steps</b></summary>

You need **Node.js 20+**, **Rust** (stable, MSVC toolchain via rustup) and **Visual Studio 2022 Build Tools** with *Desktop development with C++*.

```powershell
git clone https://github.com/migyuelito/HandStage.git
cd HandStage
npm install
npm run tauri build
```

The installers end up in `src-tauri\target\release\bundle\`.
</details>

---

## 🚀 Quick start

1. **Launch HandStage.** The **Sample Paws** preset is loaded; press keys or click and watch the Dashboard preview react.
2. **Add it to OBS:** open **OBS Setup**, click **Copy**, then in OBS add a **Browser** source with that URL and the width and height shown.
3. **Make it yours:** import your art in the **Art Library**, build your rig in the **Rig Editor**, and wire inputs to it in **Input Mapping**.
4. **Go live:** switch on **Stream-safe mode** in the top bar so nothing gets moved by accident.

> [!TIP]
> No tablet or no time to type? **Live Preview** has a simulated keyboard, mouse and pen to test everything.

Your presets and art live in `%APPDATA%\com.handstage.app` and survive reinstalls. **Settings → Back up everything** moves them to another PC.

---

## ⌨️ Default hotkeys

| Keys | Action |
|---|---|
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F9</kbd> | Show / hide overlay |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F10</kbd> | Pause / resume tracking |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F12</kbd> | 🛑 Emergency stop |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F11</kbd> | Next art set (theme) |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F8</kbd> | Next preset |

Change them, or add more (next view, stream-safe mode, hand overrides, custom animations…), on the **Hotkeys** page.

---

## 🔒 Privacy

HandStage is a **visual input tracker, not a keylogger**.

- It never records typed text, keystroke history or clipboard contents. Only the set of *currently held* keys exists, in memory.
- A key's identity reaches the overlay **only if one of your mappings uses it**. Every other key becomes an anonymous "a key was pressed" pulse.
- **Privacy mode** makes every key anonymous. **Excluded keys** and **mute combos** (e.g. hold Ctrl+Alt) silence tracking completely.
- **Emergency stop** halts all tracking instantly.
- Pen input is a live state only (near, touching, pressure, tilt, buttons, position on the tablet), never recorded. Privacy mode leaves the pen position out.
- Nothing leaves your PC. The overlay server listens on `127.0.0.1` only, requires a private token, and rejects foreign `Host` headers. There are no accounts, analytics, telemetry or cloud services. The only time HandStage goes online is to check GitHub for updates, and only if you said yes (it asks once; change it in **Settings → Updates**). That check sends your IP address and HandStage version, nothing else.
- The global input hooks are removed when HandStage exits.

---

## 🧩 How it works

```mermaid
flowchart LR
    subgraph PC["Your PC (nothing leaves it)"]
        K["⌨️ Keyboard / 🖱️ Mouse<br/>low-level hooks"] --> P
        T["✍️ Pen / tablet<br/>Raw Input digitizer"] --> P
        P["🦀 HandStage core (Rust)<br/>privacy filter · hotkeys"] -- "local WebSocket<br/>127.0.0.1 + token" --> O
        P <--> UI["🎛️ Control panel<br/>editors & live preview"]
        O["🖼️ Overlay page<br/>your rig, animated"]
    end
    O --> OBS["🎥 OBS Browser Source"]
```

- **Rust core** (Tauri 2): global keyboard/mouse hooks, Raw Input for pens, the privacy filter, hotkeys, files and the local overlay server.
- **Shared TypeScript engine**: rigs, poses, hand routing, animation clips and the renderer, used by both the panel preview and OBS, so what you see is what streams.
- **OBS** is a simple client: it reconnects by itself and never needs a refresh when you change things.

---

## 📚 Guides

| Guide | What's in it |
|---|---|
| [Changelog](CHANGELOG.md) | What changed in each version |
| [Installing](docs/INSTALL.md) | Installing, building from source, permissions |
| [OBS setup](docs/OBS.md) | Adding the overlay to OBS (tested with OBS 33) |
| [Artwork](docs/ARTWORK.md) | Preparing and mapping your art |
| [Drawing tablets](docs/TABLETS.md) | Pen support, compatibility, building a drawing rig |
| [Troubleshooting](docs/TROUBLESHOOTING.md) | Fixes for common problems |
| [Limitations](docs/LIMITATIONS.md) | What it can't do (yet) |
| [Architecture](docs/ARCHITECTURE.md) | How it works inside |
| [Test report](docs/TEST_REPORT.md) | What was tested and how |

> [!IMPORTANT]
> **Known limits:** Windows only. Games running as Administrator need HandStage run as Administrator too. Some anti-cheat systems block global input hooks. Drawing-tablet support follows the Windows Ink standard but **hasn't been tested on a physical tablet yet**. Details in [Limitations](docs/LIMITATIONS.md).

---

## 🛠️ Development

```powershell
npm install
npm run tauri dev                  # run with hot reload
npx vitest run                     # engine unit tests
cd src-tauri; cargo test --lib     # Rust unit tests
npm run tauri build                # release exe + installers
```

**Tech stack:** Tauri 2 (Rust) · React 19 + TypeScript · Vite · axum (local HTTP/WebSocket) · Windows hooks and Raw Input via `windows-sys`.

<div align="center">
<br/>
<sub>Made for VTubers who want their hands on stream, without a webcam.</sub>
</div>
