// Turns the builder's single narration recording into one clip per script line, with word timings.
//   node scripts/narration.mjs <recording.m4a>
// 1. Clean: 80 Hz low cut, spectral denoise at the measured room-tone floor, light de-ess, loudness to -16 LUFS.
// 2. Split: speech regions from silence detection, grouped into the 13 lines by the long pauses between them.
//    Pauses inside a line longer than MAX_GAP are shortened to MAX_GAP. Speech itself is never sped up.
// 3. Align: ElevenLabs forced alignment against the exact script text gives each word's start and end.
// Writes public/audio/vo/<scene>_0.mp3 and .cache/words/<scene>_0.json (the format timing.mjs reads).
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { API, key } from "./env.mjs";

const ROOT = join(fileURLToPath(import.meta.url), "../..");
const REC = join(ROOT, ".cache/rec");
const MAX_GAP = 0.34; // s of pause kept inside a line
const PAD_IN = 0.06, PAD_OUT = 0.28;
const SILENCE_DB = -42, SILENCE_MIN = 0.25, BLIP = 0.12;
const LINE_GAP = 1.0; // a pause at least this long can separate two lines

const src = process.argv[2] ?? join(REC, "raw.m4a");
mkdirSync(REC, { recursive: true });
mkdirSync(join(ROOT, "public/audio/vo"), { recursive: true });
mkdirSync(join(ROOT, ".cache/words"), { recursive: true });
const ff = (args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
// ffmpeg analysis filters report on stderr
const ffErrOf = (args) => spawnSync("ffmpeg", ["-hide_banner", ...args, "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 26 }).stderr;

// 1. clean + loudness (two-pass loudnorm)
const CLEAN = "highpass=f=80,afftdn=nr=14:nf=-58:tn=1,deesser=i=0.3";
const pass1 = ffErrOf(["-i", src, "-af", `${CLEAN},loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json`]);
const m = JSON.parse(pass1.slice(pass1.lastIndexOf("{"), pass1.lastIndexOf("}") + 1));
const norm = join(REC, "norm.wav");
ff(["-i", src, "-af", `${CLEAN},loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`, "-ar", "48000", "-ac", "1", "-c:a", "pcm_s24le", norm]);
const total = parseFloat(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", norm]).toString());

// 2. speech regions
// detected before loudness normalisation, so the threshold is relative to the recording as made
const sil = [...ffErrOf(["-i", src, "-af", `${CLEAN},silencedetect=noise=${SILENCE_DB}dB:d=${SILENCE_MIN}`]).matchAll(/silence_(start|end): ([0-9.]+)/g)].map((x) => +x[2]);
const silences = [];
for (let i = 0; i < sil.length; i += 2) silences.push([sil[i], sil[i + 1] ?? total]);
const regions = [];
let cur = 0;
for (const [a, b] of silences) { if (a - cur > BLIP) regions.push([cur, a]); cur = b; }
if (total - cur > BLIP) regions.push([cur, total]);

const script = JSON.parse(readFileSync(join(ROOT, "script.json"), "utf8"));
const ids = script.scenes.flatMap((s) => s.lines.map((_, i) => `${s.id}_${i}`));
const texts = script.scenes.flatMap((s) => s.lines.map((l) => (typeof l === "string" ? l : l.text)));

// Lines are separated by the N-1 longest pauses (all at least LINE_GAP).
const gaps = regions.slice(1).map((r, i) => ({ i: i + 1, len: r[0] - regions[i][1] })).filter((g) => g.len >= LINE_GAP);
const cuts = gaps.sort((x, y) => y.len - x.len).slice(0, ids.length - 1).map((g) => g.i).sort((x, y) => x - y);
if (cuts.length !== ids.length - 1) throw new Error(`found ${cuts.length + 1} lines, expected ${ids.length}`);
const groups = [];
let from = 0;
for (const c of [...cuts, regions.length]) { groups.push(regions.slice(from, c)); from = c; }


const report = [];
for (const [n, id] of ids.entries()) {
  const g = groups[n];
  // keep each region plus up to MAX_GAP of the pause after it
  const keep = g.map(([a, b], k) => {
    const next = g[k + 1];
    const tail = next ? Math.min(next[0] - b, MAX_GAP) : PAD_OUT;
    return [Math.max(0, a - (k === 0 ? PAD_IN : 0)), Math.min(total, b + tail)];
  });
  const parts = keep.map(([a, b], k) => `[0:a]atrim=${a.toFixed(3)}:${b.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.006,afade=t=out:st=${(b - a - 0.006).toFixed(3)}:d=0.006[p${k}]`);
  const graph = `${parts.join(";")};${keep.map((_, k) => `[p${k}]`).join("")}concat=n=${keep.length}:v=0:a=1[out]`;
  const wav = join(REC, `${id}.wav`);
  ff(["-i", norm, "-filter_complex", graph, "-map", "[out]", "-c:a", "pcm_s16le", wav]);
  const mp3 = join(ROOT, "public/audio/vo", `${id}.mp3`);
  ff(["-i", wav, "-c:a", "libmp3lame", "-b:a", "192k", mp3]);

  // 3. forced alignment against the script text
  const cache = join(REC, `${id}.align.json`);
  const audioHash = createHash("sha256").update(readFileSync(wav)).digest("hex");
  let al;
  const hit = existsSync(cache) ? JSON.parse(readFileSync(cache, "utf8")) : null;
  if (hit && hit.text === texts[n] && hit.audioHash === audioHash) al = hit.al;
  else {
    const fd = new FormData();
    fd.append("file", new Blob([readFileSync(wav)], { type: "audio/wav" }), `${id}.wav`);
    fd.append("text", texts[n]);
    const res = await fetch(`${API}/forced-alignment`, { method: "POST", headers: { "xi-api-key": key }, body: fd });
    if (!res.ok) throw new Error(`${id}: forced alignment ${res.status} ${await res.text()}`);
    al = await res.json();
    writeFileSync(cache, JSON.stringify({ text: texts[n], audioHash, al }));
  }
  const tokens = texts[n].split(/\s+/).filter(Boolean);
  const aw = al.words.filter((w) => w.text.trim());
  if (aw.length !== tokens.length) throw new Error(`${id}: ${aw.length} aligned words for ${tokens.length} script words`);
  const words = tokens.map((t, k) => ({ word: t, start: +aw[k].start.toFixed(3), end: +aw[k].end.toFixed(3), loss: +(aw[k].loss ?? 0).toFixed(3) }));
  writeFileSync(join(ROOT, ".cache/words", `${id}.json`), JSON.stringify({ tempo: 1, source: "recording", words }, null, 1));
  const dur = keep.reduce((s, [a, b]) => s + b - a, 0);
  const shaky = words.filter((w) => w.loss > 1.5).map((w) => `${w.word}(${w.loss})`);
  report.push({ id, src: `${g[0][0].toFixed(2)}-${g.at(-1)[1].toFixed(2)}`, seconds: +dur.toFixed(2), loss: +(al.loss ?? 0).toFixed(3), shaky });
}
console.table(report);
console.log(`speech total ${report.reduce((s, r) => s + r.seconds, 0).toFixed(1)} s`);
