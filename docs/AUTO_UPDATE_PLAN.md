# Plan: in-app updates (target 1.2.0)

**Goal.** HandStage tells you when a new version is out and installs it in one click, keeping all your data. No more "download the installer from GitHub and run it".

**Status:** code done (steps 1, 3, 4, 5, 7). Decisions D-024 to D-026 are in `HANDSTAGE_DECISIONS.md`. Still to do: **step 2** (your signing key), then steps 6 and 8.

### Your part: create the signing key (step 2)

1. In a terminal in the project folder, run `npx tauri signer generate -w "$env:USERPROFILE\.tauri\handstage-update.key"` and choose a strong password when asked.
2. Save the key file **and** its password in your password manager, plus one offline backup (D-025). Never commit the key file.
3. Open `handstage-update.key.pub`, copy its contents, and paste them as `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`, replacing the `REPLACE_WITH…` text. Commit that change; the public key is safe to share.
4. For each release: `$env:TAURI_SIGNING_PRIVATE_KEY_PATH = "$env:USERPROFILE\.tauri\handstage-update.key"`, `$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "<your password>"`, then `npm run release`. The script refuses to run until the public key is set.

Plain `npm run tauri build` (and building from source) needs no key: only the release script switches signing on.

---

## How it will work for users

1. HandStage checks GitHub for a newer version, either at startup (if allowed, see D1) or when you click **Settings → Check for updates**.
2. If there is one, a banner says **"HandStage 1.2.1 is available"**, with **What's new** (that version's changelog section), **Update now** and **Later**.
3. **Update now** makes a backup, downloads the installer, checks its signature, closes HandStage, installs, and starts the new version. Takes a few seconds; no admin prompt (the installer is per-user).
4. Nothing ever installs by itself. The banner never appears while **stream-safe mode** is on, so an update can't interrupt a stream (installing briefly closes the app, which stops the overlay).

**One-time catch:** versions up to 1.1.0 have no updater. Everyone has to install 1.2.0 by hand once (the README's "Updating" steps); from then on, updates are in-app.

---

## Decisions needed first

| | Decision | Options | Recommendation |
|---|---|---|---|
| **D1** | Should HandStage check for updates automatically? The README promises "offline, no telemetry". A check contacts GitHub (it sends your IP address and the HandStage version, nothing else). | (a) Off by default, button only · (b) Ask once on first start after updating · (c) On by default | **(b)**: one clear question, the answer is remembered, and the button always works. |
| **D2** | Where the update **signing key** lives. Every update must be signed with it; if it's lost, users can't receive updates and must reinstall by hand. If it leaks, someone could push a fake update. | Password manager · encrypted file + offline backup · GitHub Actions secret (only with D3b) | Password manager **plus** one offline backup. |
| **D3** | How releases are built and uploaded. | (a) On your PC with a release script, then upload to GitHub as now · (b) GitHub Actions builds and publishes when you push a version tag | **(a)** for 1.2.0 (closest to today, nothing new to learn); revisit (b) later. |

---

## Technical design

Built on Tauri's official updater plugin, so very little custom code.

- **Dependencies:** `tauri-plugin-updater` (download, signature check, install) and `tauri-plugin-process` (restart).
- **Config** (`tauri.conf.json`):
  - `bundle.createUpdaterArtifacts: true`, so each build also produces a `.sig` signature file.
  - `plugins.updater.pubkey`: the public half of the signing key (safe to commit).
  - `plugins.updater.endpoints`: `https://github.com/migyuelito/HandStage/releases/latest/download/latest.json`. GitHub always serves the newest release's file at this address, so no server is needed.
  - `plugins.updater.windows.installMode: "passive"`: shows a small progress window, no questions.
- **Capabilities:** add `updater:default` and `process:allow-restart` to `capabilities/default.json`.
- **Rust (`lib.rs` / `commands.rs`):**
  - Register both plugins.
  - Before installing: call the existing `make_backup(state, "before-update")`, stop the input hooks, and stop the overlay server cleanly.
  - Save the D1 answer as a new `Settings` field (`updateCheck: "ask" | "on" | "off"`, plus `lastUpdateCheck`). Check at most once a day.
- **Panel:**
  - **Settings → Files & backups** (or a new **Updates** card): the current version, **Check for updates**, the automatic-check toggle, and the last check time.
  - The update banner in `App.tsx`, using the existing toast and banner styles, hidden while stream-safe mode is on.
  - Errors (offline, GitHub down, bad signature) show a quiet message. They never block the app, and a bad signature never installs.
- **Release script** (`scripts/release.mjs`, for D3a):
  1. Checks that the version matches in `Cargo.toml`, `tauri.conf.json`, `Cargo.lock` and `App.tsx`, and that `CHANGELOG.md` has a section for it.
  2. Runs `tauri build` with the signing key (read from environment variables, never stored in the repo).
  3. Writes `latest.json` (version, date, that version's changelog notes, installer URL, signature).
  4. Prints the three files to attach to the GitHub release: `HandStage_X_x64-setup.exe`, its `.sig`, and `latest.json`. The `.msi` stays as a manual download for IT installs.

---

## Steps

| # | Step | Done when |
|---|---|---|
| 1 | Settle D1–D3 | Answers recorded in `HANDSTAGE_DECISIONS.md` |
| 2 | Generate the signing key (`npx tauri signer generate`), store it per D2, commit the public key | `tauri build` produces a signed `.sig` |
| 3 | Add the plugins, config, capabilities, backup and clean shutdown before install | A signed build installs over itself from a local `latest.json` |
| 4 | Settings card, update banner, D1 prompt, stream-safe rule | Every state shown in the panel (none / available / downloading / failed) |
| 5 | Release script | One command gives the files to upload; version or changelog mismatches stop it |
| 6 | Test the upgrade end to end (below) | All checks pass |
| 7 | Docs: README "Updating", privacy note, `docs/TROUBLESHOOTING.md` | Updated |
| 8 | Release 1.2.0 the usual way; 1.2.1 becomes the first in-app update | A 1.2.0 install updates itself to 1.2.1 |

---

## Testing

The test release should be a GitHub **pre-release** or a local web server serving `latest.json`, never a public "latest" release.

- Install 1.2.0, publish a test 1.2.1, update from the banner, and confirm that presets, art, settings, hotkeys and the OBS overlay all survive. Also confirm a backup was made.
- **Tampered installer** (wrong signature) → refused, nothing installed.
- **Offline / GitHub down** → quiet message, the app works normally.
- **Stream-safe mode on** → no banner, but the manual button still works.
- **Automatic check off** → no network request at startup.
- **Already on the latest version** → "You're up to date".
- **Updating while OBS is open** → the overlay reconnects by itself after the restart.

---

## Risks

- **Losing the signing key** blocks every future update (see D2). This is the biggest risk.
- **The installer isn't code-signed**, so Windows SmartScreen may warn on the in-app install too. That's a separate, paid fix (a code-signing certificate) and isn't part of this plan.
- **Privacy:** an update check is the app's first contact with the internet. D1 and the README must say so plainly.
