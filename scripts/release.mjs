// Builds a signed HandStage release and the files to attach to GitHub (D-026).
//
//   npm run release                    check versions + changelog, signed build, write release/vX.Y.Z/
//   npm run release -- --check         only the version / changelog checks
//   npm run release -- --url-base URL  point latest.json at another download folder (local update tests)
//
// The signing key never lives in the repo: set TAURI_SIGNING_PRIVATE_KEY_PATH (or
// TAURI_SIGNING_PRIVATE_KEY) and TAURI_SIGNING_PRIVATE_KEY_PASSWORD first (D-025).
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REPO = "migyuelito/HandStage";
const root = join(import.meta.dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const args = process.argv.slice(2);
const fail = (msg) => { console.error(`\n✖ ${msg}`); process.exit(1); };

// 1. every version string agrees
const version = JSON.parse(read("src-tauri/tauri.conf.json")).version;
const found = {
  "src-tauri/tauri.conf.json": version,
  "src-tauri/Cargo.toml": read("src-tauri/Cargo.toml").match(/^version = "([^"]+)"/m)?.[1],
  "src-tauri/Cargo.lock": read("src-tauri/Cargo.lock").match(/name = "handstage"\r?\nversion = "([^"]+)"/)?.[1],
  "src/panel/App.tsx": read("src/panel/App.tsx").match(/status\?\.version \?\? "([^"]+)"/)?.[1],
};
const wrong = Object.entries(found).filter(([, v]) => v !== version);
if (wrong.length) fail(`Version mismatch (tauri.conf.json says ${version}):\n${wrong.map(([f, v]) => `  ${f}: ${v ?? "not found"}`).join("\n")}`);

// 2. the changelog has this version's section; its text becomes the update notes
const notes = changelogSection(read("CHANGELOG.md"), version);
if (!notes) fail(`CHANGELOG.md has no "## [${version}]" section.`);
console.log(`✔ Version ${version} everywhere, changelog section found.`);
if (args.includes("--check")) process.exit(0);

// 3. the updater's public key is set (the private half signs the build; D-025)
const pubkey = JSON.parse(read("src-tauri/tauri.conf.json")).plugins?.updater?.pubkey ?? "";
if (!pubkey || pubkey.startsWith("REPLACE")) fail("plugins.updater.pubkey in src-tauri/tauri.conf.json is not set. Generate your signing key (see docs/AUTO_UPDATE_PLAN.md) and paste the .pub file's contents there.");

// 4. signed build
if (!process.env.TAURI_SIGNING_PRIVATE_KEY && !process.env.TAURI_SIGNING_PRIVATE_KEY_PATH) {
  fail("Set TAURI_SIGNING_PRIVATE_KEY_PATH (and TAURI_SIGNING_PRIVATE_KEY_PASSWORD) to your update signing key first. See docs/AUTO_UPDATE_PLAN.md.");
}
// the Tauri CLI reads only TAURI_SIGNING_PRIVATE_KEY (the key itself), so load a key file for it
const env = { ...process.env };
if (!env.TAURI_SIGNING_PRIVATE_KEY) env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(env.TAURI_SIGNING_PRIVATE_KEY_PATH, "utf8").trim();
env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ??= "";
// signing is switched on here only, so plain `tauri build` (build from source) needs no key
execSync(`npx tauri build --config "{\\"bundle\\":{\\"createUpdaterArtifacts\\":true}}"`, { cwd: root, stdio: "inherit", env });

// 5. release folder: installer, signature, MSI, latest.json
const bundle = join(root, "src-tauri/target/release/bundle");
const exe = `HandStage_${version}_x64-setup.exe`, msi = `HandStage_${version}_x64_en-US.msi`;
const sigPath = join(bundle, "nsis", `${exe}.sig`);
if (!existsSync(sigPath)) fail(`No signature next to the installer (${sigPath}). The build should have made it.`);
const out = join(root, "release", `v${version}`);
mkdirSync(out, { recursive: true });
copyFileSync(join(bundle, "nsis", exe), join(out, exe));
copyFileSync(sigPath, join(out, `${exe}.sig`));
if (existsSync(join(bundle, "msi", msi))) copyFileSync(join(bundle, "msi", msi), join(out, msi));
const urlBase = argValue("--url-base") ?? `https://github.com/${REPO}/releases/download/v${version}`;
const latest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: { "windows-x86_64": { signature: readFileSync(sigPath, "utf8").trim(), url: `${urlBase.replace(/\/$/, "")}/${exe}` } },
};
writeFileSync(join(out, "latest.json"), JSON.stringify(latest, null, 2) + "\n");

console.log(`
✔ Release files in release/v${version}/
  Create the GitHub release "v${version}" (tag v${version}), paste the ${version} changelog section, and attach:
    ${exe}
    ${exe}.sig
    latest.json        ← the in-app updater reads this from the newest release
    ${msi}  (optional, for IT installs)
  Publish it as the latest release (not a pre-release) once you have tested it.`);

/** Text of "## [version]" up to the next "## [" heading or the link list. */
function changelogSection(md, v) {
  const lines = md.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(`## [${v}]`));
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("## [") || /^\[[^\]]+\]: /.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n").trim();
}

function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
