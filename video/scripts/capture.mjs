// Records the live Parity site (https://parity.mrnetwork.tech) and the public explorers for the demo film.
//   node scripts/capture.mjs                 all clips
//   ONLY=memo,usecases node scripts/capture.mjs   just those (marks/meta are merged)
// Output: .cache/frames/<clip>/ (JPEG screencast + frames.json), .cache/marks.json (event times),
// .cache/meta.json (per clip: element rects in CSS px) and stills in public/stills/.
// scripts/encode.mjs turns the frames into public/footage/<clip>.mp4.
//
// The window is 1600x900 CSS px at device scale 2 (frames 3200x1800). Nothing here writes:
// every clip is a page view, a click that changes what is shown (desk, chip, tab), or
// "Verify signature", a read-only POST that recomputes a stored memo's hash. No run is
// started, nothing is bought and no transaction is sent.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const BASE = process.env.BASE || "https://parity.mrnetwork.tech";
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const FRAMES = join(ROOT, ".cache/frames");
const STILLS = join(ROOT, "public/stills");
const SCALE = 2;
const VIEW = { w: 1600, h: 900 };
const ONLY = process.env.ONLY?.split(",");
const want = (clip) => !ONLY || ONLY.includes(clip);
mkdirSync(FRAMES, { recursive: true });
mkdirSync(STILLS, { recursive: true });

const t0 = Date.now();
const log = (...a) => console.log(`+${((Date.now() - t0) / 1000).toFixed(0)}s`, ...a);
const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {});
const marks = readJson(join(ROOT, ".cache/marks.json"));
const meta = readJson(join(ROOT, ".cache/meta.json"));
const mark = (k) => { marks[k] = Date.now() / 1000; log("mark", k); };
const save = () => {
  writeFileSync(join(ROOT, ".cache/marks.json"), JSON.stringify(marks, null, 1));
  writeFileSync(join(ROOT, ".cache/meta.json"), JSON.stringify(meta, null, 1));
};

// A visible pointer (headless Chrome draws none), a click ring and an eased scroll helper.
const OVERLAY = `(() => {
  window.__ease = (el, prop, to, ms) => new Promise((done) => {
    const from = el[prop]; const start = performance.now();
    const f = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const step = (now) => { const p = Math.min(1, (now - start) / ms); el[prop] = from + (to - from) * f(p); if (p < 1) requestAnimationFrame(step); else done(el[prop]); };
    requestAnimationFrame(step);
  });
  if (document.getElementById('__cur')) return;
  const s = document.createElement('style');
  s.textContent = 'html{scroll-behavior:auto!important}#__cur{position:fixed;left:-40px;top:-40px;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;background:rgba(255,255,255,.96);box-shadow:0 0 0 2px rgba(242,106,46,.9),0 4px 16px rgba(0,0,0,.5);z-index:2147483647;pointer-events:none;opacity:0;transition:opacity .3s ease,transform .12s ease-out,left .8s cubic-bezier(.22,1,.36,1),top .8s cubic-bezier(.22,1,.36,1)}#__cur.down{transform:scale(.7)}.__ring{position:fixed;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;border:2px solid rgba(242,106,46,.95);z-index:2147483646;pointer-events:none;animation:__r .6s ease-out forwards}@keyframes __r{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}';
  document.head.appendChild(s);
  const c = document.createElement('div'); c.id = '__cur'; document.body.appendChild(c);
})()`;

let b;
const js = (e) => b.js(e);
async function overlay() { await js(OVERLAY); }
async function glide(x, y, settle = 900) {
  await js(`(() => { const k = document.getElementById('__cur'); if (k) { k.style.opacity = '1'; k.style.left = '${x}px'; k.style.top = '${y}px'; } })()`);
  await sleep(820);
  await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await sleep(Math.max(0, settle - 820));
}
async function cursorAt(x, y) {
  await js(`(() => { const k = document.getElementById('__cur'); if (!k) return; const t = k.style.transition; k.style.transition = 'opacity .3s ease'; k.style.left = '${x}px'; k.style.top = '${y}px'; k.offsetWidth; k.style.transition = t; k.style.opacity = '1'; })()`);
}
async function cursorHide() { await js(`(() => { const k = document.getElementById('__cur'); if (k) k.style.opacity = '0'; })()`); }
async function clickAt(x, y) {
  await js(`(() => { const k = document.getElementById('__cur'); k?.classList.add('down'); const r = document.createElement('div'); r.className = '__ring'; r.style.left = '${x}px'; r.style.top = '${y}px'; document.body.appendChild(r); setTimeout(() => { k?.classList.remove('down'); r.remove(); }, 650); })()`);
  await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await sleep(90);
  await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
}
const centerOf = (finder) => js(`(() => { const e = ${finder}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
const rectOf = async (finder) => { const r = await b.rectOf(finder); return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; };
/** Absolute document y of an element's top. */
const docY = (finder) => js(`(() => { const e = ${finder}; return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; })()`);
const scrollTo = (y, ms) => js(`window.__ease(document.scrollingElement, 'scrollTop', ${y}, ${ms})`);
const parkMouse = () => b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: VIEW.w - 4, y: VIEW.h - 4 });
/** Glide to an element and click it (real mouse events). */
async function press(finder, settle = 700) {
  const p = await centerOf(finder);
  if (!p) throw new Error("press: not found " + finder.slice(0, 90));
  await glide(p.x, p.y, 1000);
  await clickAt(p.x, p.y);
  await sleep(settle);
  return p;
}
/** Types text into the focused field, a key at a time, like a person. */
async function typeText(text, cps = 16) {
  for (const ch of text) {
    await b.send("Input.insertText", { text: ch });
    await sleep(1000 / cps + Math.random() * 30);
  }
}
const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim().replace(/\\s+/g, ' ').startsWith(${JSON.stringify(text)}))`;
const byAria = (sel, label) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => (e.getAttribute('aria-label') || '').startsWith(${JSON.stringify(label)}))`;
const heading = (text) => byText("h1,h2,h3", text);
async function waitFor(cond, ms = 30000, what = cond) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await js(`!!(${cond})`).catch(() => false)) return true; await sleep(400); }
  throw new Error("timed out waiting for " + String(what).slice(0, 120));
}

let stopRec = null;
async function rec(name) {
  const dir = join(FRAMES, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  stopRec = await b.screencast(dir);
  if (meta[name]) meta[name].rects = {};
  mark(`${name}:start`);
}
async function endRec(name) {
  if (!stopRec) return;
  mark(`${name}:end`);
  const frames = await stopRec();
  stopRec = null;
  const span = frames.length > 1 ? frames[frames.length - 1].t - frames[0].t : 0;
  log(`${name}: ${frames.length} frames over ${span.toFixed(1)}s (${(frames.length / Math.max(span, 0.001)).toFixed(1)} fps)`);
}
function setMeta(clip, data) {
  const prev = meta[clip] || {};
  meta[clip] = { deviceScale: SCALE, viewport: VIEW, ...prev, ...data, rects: { ...(prev.rects || {}), ...(data.rects || {}) } };
}
async function still(name, finder) { await b.shot(join(STILLS, `${name}.png`), finder); log("still", name); }

/** Opens a route, waits for it to settle, adds the pointer. */
async function open(url, { settle = 5000 } = {}) {
  await b.goto(url.startsWith("http") ? url : BASE + url, settle);
  await overlay();
  await parkMouse();
}

const secTop = (id) => docY(`document.getElementById(${JSON.stringify(id)})`);
const dismiss = async (...labels) => { for (const l of labels) await js(`(() => { const e = [...document.querySelectorAll('button,a')].find((x) => x.textContent.trim() === ${JSON.stringify(l)}); if (e) e.click(); })()`).catch(() => {}); };

// ---------------------------------------------------------------- clips
const CLIPS = {};
const DECISION_HASH = process.env.DECISION_HASH || "";

/** The landing hero, then a slow scroll through what it does. */
CLIPS.hero = async () => {
  await open("/", { settle: 6000 });
  setMeta("hero", { url: "parity.mrnetwork.tech", rects: { title: await rectOf(`document.getElementById('hero-title')`) } });
  await rec("hero");
  await sleep(4500);
  mark("hero.scroll");
  const y = await secTop("how");
  if (y) await scrollTo(y - 40, 4200);
  await sleep(3000);
  await endRec("hero");
  await still("hero");
};

/** A console view by hash route, held, then an optional slow scroll. */
const view = (clip, hash, { hold = 5000, scroll = 0, rects = {} } = {}) => async () => {
  await open(`/app#${hash}`, { settle: 7000 });
  const r = {};
  for (const [k, f] of Object.entries(rects)) r[k] = await rectOf(f);
  setMeta(clip, { url: `parity.mrnetwork.tech/app#${hash}`, rects: r });
  await rec(clip);
  await sleep(hold);
  if (scroll) { mark(`${clip}.scroll`); await js(`window.__ease(document.querySelector('#main') && document.querySelector('#main').scrollHeight > innerHeight + 10 && getComputedStyle(document.querySelector('#main')).overflowY !== 'visible' ? document.querySelector('#main') : document.scrollingElement, 'scrollTop', ${scroll}, 4000)`); await sleep(4800); }
  await endRec(clip);
  await still(clip);
};
CLIPS.overview = view("overview", "overview", { hold: 6000, scroll: 520 });
CLIPS.market = view("market", "market", { hold: 6000, scroll: 400 });
CLIPS.decisions = view("decisions", "decisions", { hold: 4000, scroll: 380, rects: { checks: `document.querySelector('table.checks')`, verdict: `document.querySelector('.verdict__action')` } });
CLIPS.hcs = view("hcs", "hcs", { hold: 7000 });
CLIPS.identity = view("identity", "identity", { hold: 5000, scroll: 420 });
CLIPS.hook = view("hook", "hook", { hold: 5000, scroll: 360 });
CLIPS.economics = view("economics", "economics", { hold: 5000, scroll: 520 });
CLIPS.track = view("track", "track", { hold: 6000, scroll: 380 });

/** Buy a live quote from the console: open the overlay, then Connect HashPack shows WalletConnect's QR. No pairing, no payment. */
CLIPS.buy = async () => {
  await open("/app#overview", { settle: 7000 });
  setMeta("buy", { url: "parity.mrnetwork.tech/app" });
  await rec("buy");
  await sleep(1500);
  mark("buy.click");
  await press(`document.querySelector('.side__buy-btn')`, 400);
  mark("buy.open");
  await waitFor(`document.querySelector('.buy-overlay')`, 8000);
  await sleep(2600);
  const btn = byText("button", "Connect HashPack");
  mark("buy.connect");
  await press(btn, 300);
  await waitFor(`document.querySelector('wcm-modal')?.shadowRoot`, 15000).catch(() => {});
  await sleep(1200);
  mark("buy.qr");
  await cursorHide();
  await sleep(4500);
  await endRec("buy");
  await still("buy");
};

/** The proof endpoint: the hashed payload and its HCS anchor (a GET, rendered by Chrome). */
CLIPS.verify = async () => {
  await open(`/verify/decision${DECISION_HASH ? "/" + DECISION_HASH : ""}`, { settle: 4000 });
  await js(`(() => { const pre = document.querySelector('pre'); if (pre) { try { pre.textContent = JSON.stringify(JSON.parse(pre.textContent), null, 2); } catch {} pre.style.cssText = 'font: 15px/1.55 "IBM Plex Mono", ui-monospace, monospace; white-space: pre-wrap; word-break: break-all; padding: 28px 40px; margin: 0; color: #f1ece1;'; document.body.style.background = '#0c0b09'; document.body.style.margin = '0'; } })()`);
  setMeta("verify", { url: "parity.mrnetwork.tech/verify/decision" });
  await rec("verify");
  await sleep(4000);
  mark("verify.scroll");
  await scrollTo(260, 3000);
  await sleep(3000);
  await endRec("verify");
  await still("verify");
};

const scan = (clip, url, hold = 6000, scroll = 0) => async () => {
  await open(url, { settle: 9000 });
  setMeta(clip, { url: url.replace(/^https:\/\//, "") });
  await dismiss("Reject", "REJECT", "Got it!", "Got it", "I understand");
  await js(`(() => { for (const b of document.querySelectorAll('button')) { const t = b.textContent.trim().toLowerCase(); if (t === 'reject' || t === 'got it!' || t === 'got it') b.click(); } })()`).catch(() => {});
  await sleep(1200);
  await rec(clip);
  await sleep(hold);
  if (scroll) { mark(`${clip}.scroll`); await scrollTo(scroll, 3500); await sleep(3500); }
  await endRec(clip);
  await still(clip);
};
CLIPS.scan_trade = scan("scan_trade", "https://hashscan.io/mainnet/transaction/1796489513.577334104", 5000, 700);
CLIPS.scan_pay = scan("scan_pay", "https://hashscan.io/mainnet/transaction/1796493270.097007104", 5000, 600);
CLIPS.scan_topic = scan("scan_topic", "https://hashscan.io/mainnet/topic/0.0.10977368", 6000, 500);
CLIPS.uniscan = scan("uniscan", "https://uniscan.xyz/tx/0x6f071e0b5e1b3ac5f802cb803af0768bcae19e0e1b93bbe38a47b8bf5114dbf3", 6000, 0);
CLIPS.etherscan_ens = scan("etherscan_ens", "https://etherscan.io/tx/0xc7abba17c7ce0e1c39a861787610073b229dc562ea31a797dd239265e46c233d", 6000, 0);

// ---------------------------------------------------------------- run
const order = Object.keys(CLIPS).filter(want);
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
b = await launch({ width: VIEW.w, height: VIEW.h, extraArgs: [`--force-device-scale-factor=${SCALE}`, "--disable-blink-features=AutomationControlled", `--user-agent=${UA}`] });
await b.send("Network.enable");
await b.send("Network.setUserAgentOverride", { userAgent: UA, platform: "MacIntel" });
await b.send("Page.addScriptToEvaluateOnNewDocument", { source: "Object.defineProperty(navigator, 'webdriver', { get: () => undefined })" });
await b.send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
await b.send("Emulation.setDeviceMetricsOverride", { width: VIEW.w, height: VIEW.h, deviceScaleFactor: SCALE, mobile: false });
const hardStop = setTimeout(() => { log("HARD TIMEOUT"); b.close(); process.exit(2); }, 1_800_000);
try {
  for (const name of order) {
    log("clip", name);
    try { await CLIPS[name](); } catch (e) { log(`CLIP ${name} FAILED`, e.message); if (stopRec) await endRec(name); }
    save();
  }
} finally {
  save();
  if (b.consoleLines.length) log("console:", b.consoleLines.slice(0, 12).join("\n"));
  clearTimeout(hardStop);
  b.close();
}
