// Checks every word cue in the scenes and Film.tsx against src/timing.json: rel("word", n) in scene files,
// w("scene", "word", n) in Film.tsx. A missing word or nth would silently fall back to the first hit.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(fileURLToPath(import.meta.url), "../..");
const T = JSON.parse(readFileSync(join(ROOT, "src/timing.json"), "utf8"));
const clean = (w) => w.toLowerCase().replace(/[^a-z0-9']/g, "");
const words = (id) => T.scenes.find((s) => s.id === id)?.lines.flatMap((l) => l.words) ?? [];
const bad = [];
let n = 0;
const check = (file, id, w, nth) => {
  n++;
  const hits = words(id).filter((x) => clean(x.word) === clean(w));
  if (hits.length <= nth) bad.push(`${file}: ${id} "${w}"${nth ? `,${nth}` : ""} (found ${hits.length})`);
};
for (const f of readdirSync(join(ROOT, "src/scenes")).filter((f) => f.endsWith(".tsx"))) {
  const src = readFileSync(join(ROOT, "src/scenes", f), "utf8");
  const id = src.match(/useCue\("([a-z]+)"\)/)?.[1];
  if (!id) continue;
  for (const m of src.matchAll(/rel\("([^"]+)"(?:,\s*(\d+))?\)/g)) check(f, id, m[1], +(m[2] ?? 0));
}
const film = readFileSync(join(ROOT, "src/Film.tsx"), "utf8");
for (const m of film.matchAll(/w\("([a-z]+)",\s*"([^"]+)"(?:,\s*(\d+))?\)/g)) check("Film.tsx", m[1], m[2], +(m[3] ?? 0));
for (const m of film.matchAll(/\.map\(\(x\) => \(\{ file: "[a-z_]+", at: w\("([a-z]+)", x\)/g)) {
  const arr = film.slice(0, m.index).match(/\[([^\[\]]+)\]\s*$/)?.[1] ?? "";
  for (const q of arr.matchAll(/"([^"]+)"/g)) check("Film.tsx", m[1], q[1], 0);
}
console.log(`${n} cues checked, ${bad.length} bad`);
for (const b of bad) console.log("  " + b);
