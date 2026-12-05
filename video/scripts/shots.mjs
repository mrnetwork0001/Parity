// Submission screenshots of the live site: node scripts/shots.mjs -> out/submission/*.png (3200x1800, read-only)
import { join } from "node:path";
import { launch, sleep } from "./cdp.mjs";
const OUT = new URL("../out/submission/", import.meta.url).pathname;
const B = "https://parity.mrnetwork.tech";
const SHOTS = [
  ["01-landing", "/"],
  ["02-console-overview", "/app#overview"],
  ["03-decisions", "/app#decisions"],
  ["04-track-record", "/app#track"],
  ["05-economics", "/app#economics"],
  ["06-ens-identity", "/app#identity"],
  ["07-uniswap-hook", "/app#hook"],
  ["08-hcs-feed", "/app#hcs"],
];
const b = await launch({ width: 1600, height: 900, extraArgs: ["--force-device-scale-factor=2"] });
await b.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false });
for (const [name, path] of SHOTS) {
  await b.goto("about:blank", 300);
  await b.goto(B + path, 7000);
  await b.js("window.scrollTo(0,0)");
  await sleep(500);
  await b.shot(join(OUT, `${name}.png`));
  console.log(name);
}
b.close();
