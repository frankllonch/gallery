/**
 * Turns the intro's drawn frames (3840x2160 PNGs, black on white) into
 * components/loader-frames.ts. Only needed when the drawings change:
 *
 *   npm i --no-save potrace
 *   node scripts/build-loader.mjs <folder with frame_01.png … frame_23.png>
 *
 * The PNGs are 7 MB; traced to outlines and with every outline that repeats
 * between frames kept once, they are about 19 KB on the wire and sharp at any
 * size. frame_24 (the pen across the lens) and frame_25 (all black) are not
 * traced: components/loader.tsx draws them itself, over the whole screen.
 */
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import potrace from "potrace";
import sharp from "sharp";

const LAST = 23;
// The part of the picture he ever takes up.
const CROP = { left: 1290, top: 450, width: 900, height: 1290 };

const dir = process.argv[2];
if (!dir) throw new Error("Which folder are the frames in?");
const files = await readdir(dir);

const trace = async (n) => {
  const name = files.find((f) => f.endsWith(`${String(n).padStart(2, "0")}.png`));
  if (!name) throw new Error(`Frame ${n} is missing`);
  const png = await sharp(path.join(dir, name)).extract(CROP).removeAlpha().png().toBuffer();
  return new Promise((ok, no) =>
    potrace.trace(png, { turdSize: 20, optTolerance: 0.8, threshold: 128 }, (err, svg) =>
      err ? no(err) : ok(svg.match(/ d="([^"]+)"/)[1])));
};

const join = (a) => a.reduce((s, n) => s + (s && n >= 0 ? " " : "") + n, "");

/** One closed outline, rewritten with whole, relative numbers. */
const shorten = (outline) => {
  const t = outline.match(/[MCL]|-?[\d.]+/g);
  const next = () => Math.round(Number(t[i++]));
  let i = 0, x = 0, y = 0, out = "", cmd = "", last = "";
  while (i < t.length) {
    if (/[MCL]/.test(t[i])) cmd = t[i++];
    if (cmd === "M") {
      x = next(); y = next();
      out += `M${join([x, y])}`;
      cmd = "L";
      continue;
    }
    const a = [];
    let X = x, Y = y;
    for (let k = 0; k < (cmd === "C" ? 3 : 1); k++) { X = next(); Y = next(); a.push(X - x, Y - y); }
    if (a.every((v) => v === 0)) continue;
    const c = cmd.toLowerCase(), s = join(a);
    out += last !== c ? c + s : s[0] === "-" ? s : ` ${s}`;
    last = c; x = X; y = Y;
  }
  return `${out}z`;
};

const parts = new Map();
const frames = [];
for (const d of await Promise.all(Array.from({ length: LAST }, (_, i) => trace(i + 1)))) {
  frames.push(d.split("M").filter((s) => s.trim()).map((s) => {
    const p = shorten(`M${s}`);
    if (!parts.has(p)) parts.set(p, parts.size);
    return parts.get(p);
  }));
}

await writeFile(new URL("../components/loader-frames.ts", import.meta.url), `// Written by scripts/build-loader.mjs. Do not edit by hand.

export const FRAME_W = ${CROP.width};
export const FRAME_H = ${CROP.height};

/** Every outline in the drawings, once. */
const PARTS = [
${[...parts.keys()].map((p) => `  "${p}",`).join("\n")}
];

/** The drawings, frame_01 first, as SVG path data. Fill with \`evenodd\`. */
export const FRAMES: readonly string[] = [
${frames.map((f) => `  [${f.join(", ")}],`).join("\n")}
].map((ids) => ids.map((i) => PARTS[i]).join(""));
`);
console.log(`${frames.length} frames, ${parts.size} outlines`);
