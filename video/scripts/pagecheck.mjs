// Audit helper: loads each page of the live site in headless Chrome at desktop and phone width and
// reports console errors, failed requests, broken images and horizontal overflow. Read-only.
//   node scripts/pagecheck.mjs
import { launch, sleep } from "./cdp.mjs";

const BASE = process.env.BASE || "https://truvian.xyz";
const PAGES = ["/", "/case", "/case?c=dTLRmqXq", "/preflight", "/preflight?m=Py5ehwTL", "/preflight?desk=settlement", "/preflight?desk=holdings", "/preflight?desk=listing", "/resolve", "/resolve?r=UnLKfa5v", "/app", "/investors", "/docs", "/docs/api", "/docs/roadmap", "/docs/limits", "/docs/results", "/docs/miner", "/docs/evaluators", "/docs/investors"];
let bad = 0;
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const b = await launch({ width: w, height: h });
  await b.send("Network.enable");
  const failed = [];
  b.on("Network.responseReceived", (p) => { if (p.response.status >= 400) failed.push(`${p.response.status} ${p.response.url.slice(0, 110)}`); });
  b.on("Network.loadingFailed", (p) => { if (!p.canceled) failed.push(`FAILED ${p.errorText} ${p.requestId}`); });
  for (const path of PAGES) {
    failed.length = 0; b.consoleLines.length = 0;
    await b.goto(BASE + path, 4500);
    const r = await b.js(`(() => { const de = document.documentElement; return { overflow: de.scrollWidth - de.clientWidth, imgs: [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src.slice(0, 90)), title: document.title.slice(0, 50), text: document.body.innerText.length, err: /Application error|Cannot GET|Not Found|undefined|NaN/.test(document.body.innerText.slice(0, 6000)) ? (document.body.innerText.match(/.{0,40}(Application error|Cannot GET|Not Found|undefined|NaN).{0,40}/) || [""])[0] : null }; })()`);
    const errs = b.consoleLines.filter((l) => l.startsWith("error") || l.startsWith("exception"));
    const issues = [];
    if (r.overflow > 2) issues.push(`overflow ${r.overflow}px`);
    if (r.imgs.length) issues.push(`broken images ${r.imgs.join(", ")}`);
    if (failed.length) issues.push(`requests: ${[...new Set(failed)].slice(0, 4).join(" | ")}`);
    if (errs.length) issues.push(`console: ${errs.slice(0, 3).join(" | ")}`);
    if (r.text < 300) issues.push(`nearly empty (${r.text} chars)`);
    if (r.err) issues.push(`text: ${r.err.replace(/\s+/g, " ")}`);
    if (issues.length) { bad++; console.log(`${w}px ${path}: ${issues.join("; ")}`); }
  }
  b.close();
  await sleep(500);
}
console.log(bad ? `${bad} page views with issues` : "all page views clean");
