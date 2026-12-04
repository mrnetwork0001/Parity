import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_HEARTBEAT_MS,
  DEFAULT_HOOK_CHAIN_ID,
  DEFAULT_MIN_SCORE_DELTA,
  HookOraclePublisher,
  explorerTxUrl,
  loadHookOracleConfig,
  normalizeScore,
  resolveHookChain,
  shouldPublish,
} from "../dist/hookOracle.js";

const cfg = { minScoreDelta: 5, heartbeatMs: 600_000 };
const HOOK = "0x5fc0E178CF015EEce3C833f93F679C2EC79da080";
// Well-known anvil/hardhat test key #0. Never holds real funds.
const TEST_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

test("loadHookOracleConfig defaults to Unichain mainnet and conservative rate limits", () => {
  const config = loadHookOracleConfig({});
  assert.equal(config.chainId, 130);
  assert.equal(DEFAULT_HOOK_CHAIN_ID, 130);
  assert.equal(config.minScoreDelta, DEFAULT_MIN_SCORE_DELTA);
  assert.equal(config.minScoreDelta, 5);
  assert.equal(config.heartbeatMs, DEFAULT_HEARTBEAT_MS);
  assert.equal(config.heartbeatMs, 600_000);
  assert.equal(config.hookAddress, undefined);
  assert.equal(config.privateKey, undefined);
  assert.equal(config.rpcUrl, undefined);
});

test("loadHookOracleConfig parses env and rejects malformed values", () => {
  const config = loadHookOracleConfig({
    HOOK_RPC_URL: " https://sepolia.unichain.org ",
    HOOK_CHAIN_ID: "1301",
    UNISWAP_V4_HOOK_ADDRESS: HOOK,
    HOOK_ORACLE_PRIVATE_KEY: TEST_KEY.slice(2),
    HOOK_MIN_SCORE_DELTA: "3",
    HOOK_HEARTBEAT_MS: "120000",
  });
  assert.equal(config.rpcUrl, "https://sepolia.unichain.org");
  assert.equal(config.chainId, 1301);
  assert.equal(config.hookAddress, HOOK);
  assert.equal(config.privateKey, TEST_KEY);
  assert.equal(config.minScoreDelta, 3);
  assert.equal(config.heartbeatMs, 120_000);

  const bad = loadHookOracleConfig({
    HOOK_CHAIN_ID: "not-a-chain",
    UNISWAP_V4_HOOK_ADDRESS: "0x1234",
    HOOK_ORACLE_PRIVATE_KEY: "0xdeadbeef",
    HOOK_MIN_SCORE_DELTA: "-1",
    HOOK_HEARTBEAT_MS: "soon",
  });
  assert.equal(bad.chainId, 130);
  assert.equal(bad.hookAddress, undefined);
  assert.equal(bad.privateKey, undefined);
  assert.equal(bad.minScoreDelta, 5);
  assert.equal(bad.heartbeatMs, 600_000);
});

test("normalizeScore rounds and clamps to 0..100", () => {
  assert.equal(normalizeScore(42.4), 42);
  assert.equal(normalizeScore(42.5), 43);
  assert.equal(normalizeScore(-3), 0);
  assert.equal(normalizeScore(180), 100);
  assert.equal(normalizeScore(Number.NaN), null);
  assert.equal(normalizeScore(Number.POSITIVE_INFINITY), null);
});

test("shouldPublish: first call always publishes", () => {
  const decision = shouldPublish(null, { score: 10, paused: false }, 0, cfg);
  assert.equal(decision.publish, true);
});

test("shouldPublish: skips small moves inside the heartbeat", () => {
  const prev = { score: 40, paused: false, publishedAtMs: 1_000 };
  assert.equal(shouldPublish(prev, { score: 40, paused: false }, 2_000, cfg).publish, false);
  assert.equal(shouldPublish(prev, { score: 44, paused: false }, 2_000, cfg).publish, false);
  assert.equal(shouldPublish(prev, { score: 36, paused: false }, 2_000, cfg).publish, false);
});

test("shouldPublish: publishes when |delta| >= minScoreDelta in either direction", () => {
  const prev = { score: 40, paused: false, publishedAtMs: 1_000 };
  assert.equal(shouldPublish(prev, { score: 45, paused: false }, 2_000, cfg).publish, true);
  assert.equal(shouldPublish(prev, { score: 35, paused: false }, 2_000, cfg).publish, true);
});

test("shouldPublish: a pause flip always publishes", () => {
  const prev = { score: 40, paused: false, publishedAtMs: 1_000 };
  assert.equal(shouldPublish(prev, { score: 40, paused: true }, 1_001, cfg).publish, true);
  const pausedPrev = { score: 40, paused: true, publishedAtMs: 1_000 };
  assert.equal(shouldPublish(pausedPrev, { score: 40, paused: false }, 1_001, cfg).publish, true);
});

test("shouldPublish: heartbeat refreshes an unchanged score", () => {
  const prev = { score: 40, paused: false, publishedAtMs: 1_000 };
  assert.equal(shouldPublish(prev, { score: 40, paused: false }, 1_000 + 599_999, cfg).publish, false);
  const decision = shouldPublish(prev, { score: 40, paused: false }, 1_000 + 600_000, cfg);
  assert.equal(decision.publish, true);
  assert.match(decision.reason, /heartbeat/);
});

test("shouldPublish: minScoreDelta 0 does not spam identical scores", () => {
  const prev = { score: 40, paused: false, publishedAtMs: 1_000 };
  const zero = { minScoreDelta: 0, heartbeatMs: 600_000 };
  assert.equal(shouldPublish(prev, { score: 40, paused: false }, 2_000, zero).publish, false);
  assert.equal(shouldPublish(prev, { score: 41, paused: false }, 2_000, zero).publish, true);
});

test("HookOraclePublisher is disabled (never throws) when unconfigured", async () => {
  const publisher = new HookOraclePublisher(loadHookOracleConfig({}));
  assert.equal(publisher.enabled, false);
  const result = await publisher.maybePublish(55, false);
  assert.equal(result.status, "disabled");
  assert.equal(result.chainId, 130);
  assert.match(result.reason, /UNISWAP_V4_HOOK_ADDRESS/);
  assert.match(result.reason, /HOOK_ORACLE_PRIVATE_KEY/);
  assert.equal(await publisher.readState(), null);
});

test("HookOraclePublisher is enabled with hook + key on a built-in chain, and rejects invalid scores", async () => {
  const publisher = new HookOraclePublisher(
    loadHookOracleConfig({ UNISWAP_V4_HOOK_ADDRESS: HOOK, HOOK_ORACLE_PRIVATE_KEY: TEST_KEY }),
  );
  assert.equal(publisher.enabled, true);
  const result = await publisher.maybePublish(Number.NaN, false);
  assert.equal(result.status, "error");
  assert.equal(publisher.lastPublished, null);
});

test("unknown chain ids need an explicit RPC URL", () => {
  assert.equal(resolveHookChain(424242), undefined);
  assert.equal(resolveHookChain(424242, "http://127.0.0.1:8545")?.id, 424242);
  const publisher = new HookOraclePublisher({
    chainId: 424242,
    hookAddress: HOOK,
    privateKey: TEST_KEY,
    minScoreDelta: 5,
    heartbeatMs: 600_000,
  });
  assert.equal(publisher.enabled, false);
});

test("explorer URLs per chain", () => {
  const hash = "0xabc";
  assert.equal(explorerTxUrl(130, hash), "https://uniscan.xyz/tx/0xabc");
  assert.equal(explorerTxUrl(1, hash), "https://etherscan.io/tx/0xabc");
  assert.equal(explorerTxUrl(1301, hash), "https://sepolia.uniscan.xyz/tx/0xabc");
  assert.equal(explorerTxUrl(11155111, hash), "https://sepolia.etherscan.io/tx/0xabc");
  assert.equal(explorerTxUrl(424242, hash), undefined);
});
