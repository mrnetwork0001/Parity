// Reads every record the film quotes back from the chains into data/onchain.json (read-only).
//   node scripts/onchain.mjs
// Hedera: Mirror Node (transactions, HCS messages). Ethereum and Unichain: public JSON-RPC receipts.
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "../..");
const MIRROR = "https://mainnet-public.mirrornode.hedera.com/api/v1";
const ETH_RPC = process.env.ETH_RPC || "https://ethereum-rpc.publicnode.com";
const UNI_RPC = process.env.UNI_RPC || "https://mainnet.unichain.org";
const USDC = "0.0.456858";
const DESK = "0.0.10977343";
const TOPICS = { decisions: "0.0.10977368", pnl: "0.0.10977369", track: "0.0.10977370" };
const HOOK = "0x8F28501B07e8D7985b9fef67019A283D7ee56080";

const get = async (u) => {
  const r = await fetch(u, { headers: { "user-agent": "parity-film" } });
  if (!r.ok) throw new Error(`${r.status} ${u}`);
  return r.json();
};
const iso = (ts) => new Date(Number(ts.split(".")[0]) * 1000).toISOString().replace(".000Z", "Z");
const mirrorId = (id) => id.replace("@", "-").replace(/\.(\d+)$/, "-$1");

async function hederaTx(what, txId) {
  const j = await get(`${MIRROR}/transactions/${mirrorId(txId)}`);
  const t = j.transactions[0];
  // token transfers across the parent and its child records (a swap pays out in a child)
  const tok = j.transactions.flatMap((r) => (r.token_transfers || []).map((x) => ({ token: x.token_id, account: x.account, amount: x.amount, nonce: r.nonce })));
  const hbar = (t.transfers || []).filter((x) => !/^0\.0\.\d{1,3}$/.test(x.account) && x.account !== "0.0.98");
  return {
    what, network: "Hedera mainnet", transactionId: txId, consensusTimestamp: t.consensus_timestamp, timestampISO: iso(t.consensus_timestamp),
    name: t.name, result: t.result, memo: Buffer.from(t.memo_base64 || "", "base64").toString(), chargedFeeTinybar: t.charged_tx_fee,
    tokenTransfers: tok, hbarTransfers: hbar.map((x) => ({ account: x.account, amount: x.amount })),
    children: j.transactions.length - 1,
    explorer: `https://hashscan.io/mainnet/transaction/${t.consensus_timestamp}`,
  };
}

async function hcsMessage(what, topic, seq) {
  const m = await get(`${MIRROR}/topics/${topic}/messages/${seq}`);
  return { what, topic, sequenceNumber: seq, consensusTimestamp: m.consensus_timestamp, timestampISO: iso(m.consensus_timestamp), payload: JSON.parse(Buffer.from(m.message, "base64").toString()), explorer: `https://hashscan.io/mainnet/transaction/${m.consensus_timestamp}` };
}

async function topicCount(topic) {
  const j = await get(`${MIRROR}/topics/${topic}/messages?limit=1&order=desc`);
  return j.messages[0]?.sequence_number ?? 0;
}

const rpc = async (url, method, params) => {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(JSON.stringify(j.error));
  return j.result;
};
async function evmTx(what, network, url, explorer, hash) {
  const rc = await rpc(url, "eth_getTransactionReceipt", [hash]);
  if (!rc) return { what, network, hash, found: false };
  const blk = await rpc(url, "eth_getBlockByNumber", [rc.blockNumber, false]);
  return { what, network, hash, found: true, status: rc.status === "0x1" ? "success" : "reverted", blockNumber: parseInt(rc.blockNumber, 16), timestampISO: new Date(parseInt(blk.timestamp, 16) * 1000).toISOString().replace(".000Z", "Z"), from: rc.from, to: rc.to, explorer: `${explorer}/tx/${hash}` };
}

const out = { readAt: new Date().toISOString(), hedera: {}, hcs: {}, evm: {}, unichain: {} };

// Hedera: the desk's two live swaps, the first HashPack payment from the outside account, and a test payment.
out.hedera.trade_sell = await hederaTx("live swap: SELL_HBAR 111.798313 HBAR on SaucerSwap V2", "0.0.10977343@1796489505.632112037");
out.hedera.trade_buy = await hederaTx("live swap: BUY_HBAR 1.223694 USDC on SaucerSwap V2", "0.0.10977343@1796489593.943636753");
out.hedera.pay_first_external = await hederaTx("x402 quote paid by 0.0.10978412 (HashPack), settled by Blocky402", "0.0.10571514@1796493264.813637303");
out.hedera.pay_last_external = await hederaTx("x402 quote paid by 0.0.10978412, 22nd payment", "0.0.10571514@1796494562.760465589");

// HCS: the cold-open veto, the live trade record, and the anchor of a verified quote.
out.hcs.veto = await hcsMessage("decision vetoed at toxicity 98.09", TOPICS.decisions, 137);
out.hcs.exec_sell = await hcsMessage("execution record of the SELL_HBAR swap", TOPICS.decisions, 227);
out.hcs.anchor_273 = await hcsMessage("decision anchored for the verified quote", TOPICS.decisions, 273);
out.hcs.counts = Object.fromEntries(await Promise.all(Object.entries(TOPICS).map(async ([k, t]) => [k, { topic: t, messages: await topicCount(t) }])));

// The decisions topic: how many decision records (schema parity.decision.v1) it holds.
{
  let n = 0, u = `${MIRROR}/topics/${TOPICS.decisions}/messages?limit=100&order=asc`;
  while (u) {
    const j = await get(u);
    for (const m of j.messages) { try { if (JSON.parse(Buffer.from(m.message, "base64").toString()).schema === "parity.decision.v1") n++; } catch {} }
    u = j.links?.next ? `https://mainnet-public.mirrornode.hedera.com${j.links.next}` : null;
  }
  out.hcs.decisionRecords = n;
}

// x402 revenue from the outside account, read from the P&L topic.
{
  const rows = [];
  let u = `${MIRROR}/topics/${TOPICS.pnl}/messages?limit=100&order=asc`;
  while (u) {
    const j = await get(u);
    for (const m of j.messages) { try { const p = JSON.parse(Buffer.from(m.message, "base64").toString()); if (p.category === "X402_FEE") rows.push({ seq: m.sequence_number, ts: iso(m.consensus_timestamp), payer: p.counterparty, usd: p.amountUsd, builder: !!p.isBuilderWallet, tx: p.txRef }); } catch {} }
    u = j.links?.next ? `https://mainnet-public.mirrornode.hedera.com${j.links.next}` : null;
  }
  const ext = rows.filter((r) => !r.builder);
  out.hcs.x402 = { external: ext.length, externalUsd: +ext.reduce((s, r) => s + r.usd, 0).toFixed(4), externalPayers: [...new Set(ext.map((r) => r.payer))], first: ext[0], last: ext.at(-1), builderExcluded: rows.filter((r) => r.builder).length };
}

// Ethereum: ENS name, subname and ERC-8004 registration (mainnet).
const ETH = [
  ["ens_register", "ETHRegistrar.register(parity-vault.eth, 90 days)", "0xc7abba17c7ce0e1c39a861787610073b229dc562ea31a797dd239265e46c233d"],
  ["ens_userregistry", "UserRegistry proxy for parity-vault.eth", "0x4fa21d9b36576d8ee1e93d8a0334aecc1db53ae0732d4619e2b093a0d32c184e"],
  ["ens_subregistry", "setSubregistry(parity-vault.eth)", "0x493fc0f632c7ad1180be04baf5a0e8f9479bb2483ef4213dda86d00a8a316c02"],
  ["erc8004_register", "ERC-8004 IdentityRegistry.register (agent 56852)", "0xd34a19c0fc09e501f02aefe6e6b0b8fe468c37653849a90f8684927b51178f64"],
  ["ens_profile", "publish profile: resolver.multicall(24 setters) on desk.parity-vault.eth", "0xa3819965ef09a54005868da6d2de1d98a7517f79f5d734fc2398fc81dbfd64c6"],
];
for (const [k, what, h] of ETH) out.evm[k] = await evmTx(what, "Ethereum mainnet", ETH_RPC, "https://etherscan.io", h);

// Unichain: the hook deploy and score pushes, plus the live fee read from the contract.
const UNI = [
  ["hook_deploy", "ParityLvrShieldHook deployed (CREATE2)", "0xcc13393ea8d066bb78e412989a54422fbfb4cd8c7dc334ce913111bf12124c1b"],
  ["hook_score_47", "setToxicityOracle(47, false)", "0x6f071e0b5e1b3ac5f802cb803af0768bcae19e0e1b93bbe38a47b8bf5114dbf3"],
];
for (const [k, what, h] of UNI) out.unichain[k] = await evmTx(what, "Unichain", UNI_RPC, "https://uniscan.xyz", h);
const call = async (sig) => parseInt(await rpc(UNI_RPC, "eth_call", [{ to: HOOK, data: sig }, "latest"]), 16);
// currentFee() and isStale() selectors
out.unichain.live = { hook: HOOK, currentFee: await call("0xda3c300d").catch(() => null), readAt: new Date().toISOString() };

mkdirSync(join(ROOT, "data"), { recursive: true });
writeFileSync(join(ROOT, "data/onchain.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, (k, v) => (k === "payload" ? undefined : v), 1).slice(0, 4000));
