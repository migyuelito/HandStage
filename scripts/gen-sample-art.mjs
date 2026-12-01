// Generates the original sample artwork bundled with HandStage.
// Run: node scripts/gen-sample-art.mjs
import { writeFileSync } from "node:fs";
const out = new URL("../src-tauri/sample/", import.meta.url);
const sets = {
  day: { fur: "#F7D9C8", fur2: "#EBC1AC", line: "#5B3A4A", sleeve: "#7C6CF2", cuff: "#FFFFFF", bean: "#F29BB0" },
  night: { fur: "#45405E", fur2: "#36324B", line: "#D9CCFF", sleeve: "#1F1B2E", cuff: "#8C7BFF", bean: "#B79CFF" },
};
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;
const toes = (c, cx, cy, rx, spread, r, lift = [0, 0, 0, 0]) =>
  [-1.5, -0.5, 0.5, 1.5].map((k, i) => `<circle cx="${cx + k * spread}" cy="${cy - Math.abs(k) * 7 - lift[i]}" r="${r}" fill="${c.fur}" stroke="${c.line}" stroke-width="5"/>`).join("") +
  [-1, 0, 1].map((k) => `<path d="M${cx + k * spread} ${cy - 30 - Math.abs(k) * 4} q 0 14 0 22" stroke="${c.line}" stroke-width="4" stroke-linecap="round" fill="none" opacity=".45"/>`).join("");
const sleeve = (c, x, w, h) =>
  `<rect x="${x}" y="-10" width="${w}" height="${h}" rx="18" fill="${c.sleeve}" stroke="${c.line}" stroke-width="5"/>` +
  `<rect x="${x - 6}" y="${h - 46}" width="${w + 12}" height="34" rx="14" fill="${c.cuff}" stroke="${c.line}" stroke-width="5"/>`;

function leftPaw(c, press) {
  const cy = press ? 228 : 214, rx = press ? 76 : 70, ry = press ? 56 : 62;
  const lines = press ? `<g stroke="${c.line}" stroke-width="5" stroke-linecap="round" opacity=".6"><path d="M48 292 l-18 12"/><path d="M130 304 v18"/><path d="M212 292 l18 12"/></g>` : "";
  return svg(260, 330, `${sleeve(c, 82, 96, 162)}
<ellipse cx="130" cy="${cy}" rx="${rx}" ry="${ry}" fill="${c.fur}" stroke="${c.line}" stroke-width="5"/>
<ellipse cx="112" cy="${cy - 20}" rx="26" ry="14" fill="#fff" opacity=".35"/>
${toes(c, 130, cy + ry - 6, rx, press ? 31 : 28, press ? 19 : 18)}${lines}`);
}
function rightPaw(c, click) {
  const cy = click ? 128 : 120;
  const lift = click ? [-6, -4, 0, 0] : [0, 0, 0, 0];
  return svg(240, 320, `${sleeve(c, 74, 92, 92)}
<ellipse cx="120" cy="${cy}" rx="62" ry="54" fill="${c.fur}" stroke="${c.line}" stroke-width="5"/>
<ellipse cx="104" cy="${cy - 18}" rx="22" ry="12" fill="#fff" opacity=".35"/>
${toes(c, 120, cy + 48, 62, 25, 16, lift)}
${click ? `<circle cx="82" cy="${cy + 60}" r="7" fill="${c.bean}"/>` : ""}`);
}
const mouseBody = (c) => svg(240, 320, `
<path d="M120 92 C 52 92 52 150 52 200 C 52 262 84 298 120 298 C 156 298 188 262 188 200 C 188 150 188 92 120 92 Z" fill="#E9ECF5" stroke="${c.line}" stroke-width="5"/>
<path d="M54 172 H186" stroke="${c.line}" stroke-width="4" opacity=".55"/><path d="M120 94 V172" stroke="${c.line}" stroke-width="4" opacity=".55"/>
<rect x="111" y="112" width="18" height="40" rx="9" fill="#9AA3BE" stroke="${c.line}" stroke-width="4"/>`);
const mouseLeft = svg(240, 320, `<path d="M118 96 C 60 98 56 150 56 170 H118 Z" fill="#7CF2C8" opacity=".85"/>`);
const mouseRight = svg(240, 320, `<path d="M122 96 C 180 98 184 150 184 170 H122 Z" fill="#FFB86B" opacity=".85"/>`);
const mouseWheel = svg(240, 320, `<rect x="109" y="110" width="22" height="44" rx="11" fill="#6BD5FF"/>
<path d="M120 70 l-12 14 h24 z M120 196 l-12 -14 h24 z" fill="#6BD5FF" stroke="#2B6C8A" stroke-width="3"/>`);
const keyboard = svg(600, 240, (() => {
  let k = `<rect x="6" y="6" width="588" height="228" rx="26" fill="#2B2D42" stroke="#15161F" stroke-width="6"/>`;
  const rows = [[14, 0], [13, 18], [12, 28], [11, 44]];
  rows.forEach(([n, off], r) => {
    for (let i = 0; i < n; i++) k += `<rect x="${28 + off + i * 39}" y="${26 + r * 42}" width="33" height="34" rx="7" fill="#EDF2F4" stroke="#8D99AE" stroke-width="2"/>`;
  });
  k += `<rect x="150" y="194" width="300" height="30" rx="8" fill="#EDF2F4" stroke="#8D99AE" stroke-width="2"/>`;
  k += `<circle cx="560" cy="210" r="6" fill="#7C6CF2"/>`;
  return k;
})());
const sparkle = svg(160, 160, `<g fill="#FFE27A" stroke="#C98A12" stroke-width="4" stroke-linejoin="round">
<path d="M80 8 L94 64 L150 80 L94 96 L80 152 L66 96 L10 80 L66 64 Z"/></g>
<circle cx="132" cy="28" r="8" fill="#FFF3B5"/><circle cx="28" cy="132" r="6" fill="#FFF3B5"/>`);

const files = {
  "keyboard.svg": keyboard, "mouse-body.svg": mouseBody(sets.day), "mouse-left.svg": mouseLeft,
  "mouse-right.svg": mouseRight, "mouse-wheel.svg": mouseWheel, "sparkle.svg": sparkle,
};
for (const [name, c] of Object.entries(sets)) {
  files[`paw-left-idle-${name}.svg`] = leftPaw(c, false);
  files[`paw-left-press-${name}.svg`] = leftPaw(c, true);
  files[`paw-right-idle-${name}.svg`] = rightPaw(c, false);
  files[`paw-right-click-${name}.svg`] = rightPaw(c, true);
}
for (const [f, s] of Object.entries(files)) writeFileSync(new URL(f, out), s);
console.log(Object.keys(files).join("\n"));
