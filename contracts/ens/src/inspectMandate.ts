import "./env.js";
import { readEnsMandate } from "./mandate.js";

/** ens:inspect [name]: print the live mandate + ENSIP-25/26/28/31 profile as JSON. */
async function main(): Promise<void> {
  const ensName = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? process.env.ENS_SUBNAME;
  const result = await readEnsMandate({ ensName });
  console.log(JSON.stringify(result, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  if (result.source === "unavailable") process.exitCode = 2;
}

main().catch((err) => {
  console.error("[parity-ens] inspect failed:", err);
  process.exit(1);
});
