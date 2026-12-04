import assert from "node:assert/strict";
import test from "node:test";
import { decodeFunctionData, domainSeparator, keccak256, namehash, parseAbi, stringToHex, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { packetToBytes, toCoinType } from "viem/ens";
import {
  CONSENT_TYPEHASH,
  ENS_CHAINS,
  ENSIP28_DOMAIN_NAME,
  ERC8004_IDENTITY_REGISTRIES,
  PARITY_MANDATE_KEYS,
  RESOLVER_ROLES,
  buildAgentProfileRecords,
  buildErc8004Registration,
  decodeAccountList,
  decodePaymentPreferences,
  encodeEip155InteropAddress,
  encodePaymentPreferences,
  encodeRecordCalls,
  evmAddressToHederaEntityId,
  formatEnsip25Key,
  hederaEntityIdToEvmAddress,
  parseMandateTextRecords,
  predictProxyAddress,
  readEnsMandate,
  signAccountConsent,
  textRecordResource,
  validateRegistrationFile,
  verifyOwnedAccount,
} from "../dist/index.js";

const MAINNET_8004 = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
const NAME = "desk.parity-vault.eth";
const NODE = namehash(NAME);
// Well-known throwaway test keys (never funded).
const AGENT = privateKeyToAccount("0x0000000000000000000000000000000000000000000000000000000000000001");
const HEDERA_ECDSA = privateKeyToAccount("0x0000000000000000000000000000000000000000000000000000000000000002");
const NOW_MS = Date.UTC(2026, 11, 4);
const NOW_SEC = BigInt(NOW_MS / 1000);

// ---------------------------------------------------------------------------
// Fake EnsRecordReader (no network)
// ---------------------------------------------------------------------------
type Records = {
  texts?: Record<string, string>;
  datas?: Record<string, `0x${string}`>;
  addrs?: Record<string, `0x${string}`>;
  resolver?: `0x${string}`;
  roles?: Set<string>;
};

function fakeReader(records: Records, opts: { fail?: () => boolean; chainId?: number } = {}) {
  const guard = () => {
    if (opts.fail?.()) throw new Error("HTTP request failed: fetch failed (simulated RPC outage)");
  };
  return {
    chainId: opts.chainId ?? 1,
    async getBlockNumber() {
      guard();
      return 123n;
    },
    async getText(_name: string, key: string) {
      guard();
      const v = records.texts?.[key];
      return v === undefined || v === "" ? null : v;
    },
    async getData(_name: string, key: string) {
      guard();
      return records.datas?.[key] ?? null;
    },
    async getAddress(_name: string, coinType?: bigint) {
      guard();
      return records.addrs?.[String(coinType ?? 60n)] ?? null;
    },
    async getResolver() {
      guard();
      return records.resolver ?? null;
    },
    async hasRoles(_c: string, resource: bigint, _r: bigint, account: string) {
      guard();
      return records.roles?.has(`${resource}:${account.toLowerCase()}`) ?? false;
    },
    async getCode() {
      return "0x" as const; // EOAs
    },
  };
}

function recordsFromSet(set: ReturnType<typeof buildAgentProfileRecords>): Records {
  return {
    texts: Object.fromEntries(set.texts),
    datas: Object.fromEntries(set.datas),
    addrs: Object.fromEntries(set.addrs.map(([c, a]) => [String(c), a])),
    resolver: "0x1111111111111111111111111111111111111111",
  };
}

const baseOpts = {
  ensName: NAME,
  agentId: "7",
  erc8004ChainId: 1,
  erc8004Registry: MAINNET_8004,
  hederaAccountId: "0.0.1234",
  hederaNetwork: "hedera:mainnet" as const,
  mode: "live" as const,
  now: () => NOW_MS,
  env: {} as NodeJS.ProcessEnv,
};

// ---------------------------------------------------------------------------
// ENSIP-25 / ERC-7930
// ---------------------------------------------------------------------------
test("ENSIP-25 key uses the ERC-7930 registry encoding (spec example)", () => {
  assert.equal(
    formatEnsip25Key(1, MAINNET_8004, "167"),
    "agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]"
  );
  assert.equal(
    formatEnsip25Key(11155111, ERC8004_IDENTITY_REGISTRIES[11155111], "7"),
    "agent-registration[0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e][7]"
  );
  assert.throws(() => formatEnsip25Key(1, MAINNET_8004, "1]"));
});

test("ENSIP-31 payment-preference encodes/decodes the spec example and Hedera USDC", () => {
  assert.equal(encodeEip155InteropAddress(1, "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"), "0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48");
  assert.equal(encodeEip155InteropAddress(8453, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"), "0x0001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda02913");
  assert.equal(encodeEip155InteropAddress(1), "0x00010000010100");
  const specRecord =
    "0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb480001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda0291300010000010100";
  assert.equal(
    encodePaymentPreferences([
      { chainId: 1, token: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" },
      { chainId: 8453, token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
      { chainId: 1 },
    ]),
    specRecord
  );
  const decoded = decodePaymentPreferences(specRecord);
  assert.equal(decoded.valid, true);
  assert.equal(decoded.entries.length, 3);
  assert.equal(decoded.entries[2].asset, "native");
  assert.equal(decoded.entries[1].caip2, "eip155:8453");

  // Hedera mainnet USDC (HTS 0.0.456858) via its long-zero EVM address on chain 295.
  const usdc = hederaEntityIdToEvmAddress("0.0.456858");
  assert.equal(usdc.toLowerCase(), "0x000000000000000000000000000000000006f89a");
  assert.equal(evmAddressToHederaEntityId(usdc), "0.0.456858");
  const hedera = decodePaymentPreferences(encodePaymentPreferences([{ chainId: 295, token: usdc }]));
  assert.equal(hedera.entries[0].hedera?.network, "hedera:mainnet");
  assert.equal(hedera.entries[0].hedera?.caip19, "hedera:mainnet/token:0.0.456858");
  assert.equal(hedera.entries[0].caip19, "eip155:295/erc20:0x000000000000000000000000000000000006f89a");

  // Malformed => whole record ignored.
  const bad = decodePaymentPreferences(`${specRecord}0001`);
  assert.equal(bad.valid, false);
  assert.deepEqual(bad.entries, []);
});

// ---------------------------------------------------------------------------
// ENSIP-28
// ---------------------------------------------------------------------------
test("ENSIP-28 constants match the spec", () => {
  assert.equal(keccak256(stringToHex("Consent(bytes32 node,uint256 accountChainId,address account,uint256 expiresAt)")), CONSENT_TYPEHASH);
  assert.equal(
    domainSeparator({ domain: { name: ENSIP28_DOMAIN_NAME, version: "1", chainId: 1 } }),
    "0xefbd5fd6831eeaf1b039217878898cb25c5afb12a1789321e1e4b870d56bdab0"
  );
  assert.equal(
    domainSeparator({ domain: { name: ENSIP28_DOMAIN_NAME, version: "1", chainId: 11155111 } }),
    "0x0e8de794261382cbb6e04b05bebc36d7e32e3461ee7f992d81fb7236a1419cd6"
  );
});

test("ENSIP-28 consent verifies and rejects replay / expiry", async () => {
  const expiresAt = NOW_SEC + 86_400n * 30n;
  const p = await signAccountConsent(AGENT, { node: NODE, ensChainId: 1, accountChainId: 1, expiresAt });
  assert.equal(p.key, `accounts[1][${AGENT.address.toLowerCase()}]`);
  const ok = await verifyOwnedAccount({ node: NODE, ensChainId: 1, accountChainId: 1, account: AGENT.address, proof: p.value, nowSec: NOW_SEC });
  assert.equal(ok.verified, true);
  assert.equal(ok.method, "ecrecover");

  const otherName = await verifyOwnedAccount({ node: namehash("evil.eth"), ensChainId: 1, accountChainId: 1, account: AGENT.address, proof: p.value, nowSec: NOW_SEC });
  assert.equal(otherName.verified, false);
  const otherDeployment = await verifyOwnedAccount({ node: NODE, ensChainId: 11155111, accountChainId: 1, account: AGENT.address, proof: p.value, nowSec: NOW_SEC });
  assert.equal(otherDeployment.verified, false);
  const expired = await verifyOwnedAccount({ node: NODE, ensChainId: 1, accountChainId: 1, account: AGENT.address, proof: p.value, nowSec: expiresAt });
  assert.equal(expired.reason, "proof expired");
  const tooLong = await signAccountConsent(AGENT, { node: NODE, ensChainId: 1, accountChainId: 1, expiresAt: NOW_SEC + 86_400n * 800n });
  const r = await verifyOwnedAccount({ node: NODE, ensChainId: 1, accountChainId: 1, account: AGENT.address, proof: tooLong.value, nowSec: NOW_SEC });
  assert.equal(r.verified, false);
  const missing = await verifyOwnedAccount({ node: NODE, ensChainId: 1, accountChainId: 1, account: AGENT.address, proof: null, nowSec: NOW_SEC });
  assert.equal(missing.verified, false);
});

// ---------------------------------------------------------------------------
// Mandate parsing (unchanged semantics)
// ---------------------------------------------------------------------------
test("parses mandate revocation accurately", () => {
  const mandate = parseMandateTextRecords(
    {
      "parity.revoked": "true",
      "parity.maxLtvBps": "5000",
      "parity.maxNotionalUsd": "750",
      "parity.allowedPools": "saucerswap-hbar-usdc-v2, saucerswap-usdc-sauce-v2",
    },
    { ensName: NAME, agentId: "7", erc8004Registry: MAINNET_8004, hederaAccountId: "0.0.123456", updatedAtBlock: 777, ensip25Verified: true }
  );
  assert.equal(mandate.revoked, true);
  assert.equal(mandate.active, false);
  assert.equal(mandate.maxLtvBps, 5000);
  assert.equal(mandate.maxNotionalUsd, 750);
  assert.deepEqual(mandate.allowedPools, ["saucerswap-hbar-usdc-v2", "saucerswap-usdc-sauce-v2"]);
});

// ---------------------------------------------------------------------------
// Full profile round trip + fail-closed behaviour
// ---------------------------------------------------------------------------
async function fullProfileRecords(): Promise<Records> {
  const expiresAt = NOW_SEC + 86_400n * 180n;
  const a = await signAccountConsent(AGENT, { node: NODE, ensChainId: 1, accountChainId: 1, expiresAt });
  const h = await signAccountConsent(HEDERA_ECDSA, { node: NODE, ensChainId: 1, accountChainId: 295, expiresAt });
  const set = buildAgentProfileRecords({
    ensName: NAME,
    ensChainId: 1,
    description: "Parity desk",
    avatar: "https://example.org/parity.png",
    endpoints: { x402: "https://gw.example.org", ucp: "https://gw.example.org/.well-known/ucp", mcp: "https://gw.example.org/mcp", a2a: undefined },
    ensip25: { chainId: 1, registry: MAINNET_8004, agentId: "7" },
    address: AGENT.address,
    hederaAccountId: "0.0.1234",
    hederaNetwork: "hedera:mainnet",
    ownedAccounts: [
      { chainId: 1, account: AGENT.address, proof: a.value },
      { chainId: 295, account: HEDERA_ECDSA.address, proof: h.value },
    ],
    paymentPreferences: [{ chainId: 295, token: hederaEntityIdToEvmAddress("0.0.456858") }],
    mandate: { paused: false, revoked: false, maxLtvBps: 6000, maxNotionalUsd: 500, maxSlippageBps: 40, minRebalanceEvUsd: 0.05, allowedPools: ["saucerswap-hbar-usdc-v2"] },
    fleet: ["quote.desk.parity-vault.eth"],
  });
  return recordsFromSet(set);
}

test("live read: full ENSIP-25/26/28/31 profile parses and mandate is active", async () => {
  const records = await fullProfileRecords();
  const res = await readEnsMandate({ ...baseOpts, reader: fakeReader(records), cache: new Map() });
  assert.equal(res.source, "mainnet-live");
  assert.equal(res.mandate.active, true, res.reasons.join("; "));
  assert.equal(res.ensip25Value, "1");
  assert.equal(res.mandate.maxNotionalUsd, 500);
  assert.equal(res.readAtMs, NOW_MS);
  const p = res.profile!;
  assert.ok(p);
  assert.equal(p.description, "Parity desk");
  assert.equal(p.avatar, "https://example.org/parity.png");
  assert.equal(p.address, AGENT.address);
  assert.deepEqual(p.endpoints, { mcp: "https://gw.example.org/mcp", x402: "https://gw.example.org", ucp: "https://gw.example.org/.well-known/ucp" });
  assert.equal(p.registration?.verified, true);
  assert.equal(p.registration?.registryChainId, 1);
  assert.equal(p.hederaAccountId, "0.0.1234");
  assert.equal(p.hederaEvmAddress?.toLowerCase(), hederaEntityIdToEvmAddress("0.0.1234").toLowerCase());
  assert.equal(p.ownedAccounts.length, 2);
  assert.ok(p.ownedAccounts.every((o) => o.verified), JSON.stringify(p.ownedAccounts));
  assert.deepEqual(p.ownedAccounts.map((o) => o.chainId).sort(), [1, 295]);
  assert.equal(p.paymentPreferences.entries[0].hedera?.caip19, "hedera:mainnet/token:0.0.456858");
  assert.deepEqual(p.fleet, ["quote.desk.parity-vault.eth"]);
  assert.equal((p.agentContextJson as { ens: string }).ens, NAME);
  assert.deepEqual(decodeAccountList(records.datas!["accounts[1]"]), [AGENT.address]);
});

test("fail-closed: missing or empty ENSIP-25 record => inactive", async () => {
  const records = await fullProfileRecords();
  const key = formatEnsip25Key(1, MAINNET_8004, "7");
  delete records.texts![key];
  const res = await readEnsMandate({ ...baseOpts, reader: fakeReader(records), cache: new Map() });
  assert.equal(res.source, "mainnet-live");
  assert.equal(res.mandate.active, false);
  assert.equal(res.ensip25Value, null);
  assert.match(res.reasons.join(" "), /NOT verified/);

  records.texts![key] = "";
  const res2 = await readEnsMandate({ ...baseOpts, reader: fakeReader(records), cache: new Map() });
  assert.equal(res2.mandate.active, false);
});

test("fail-closed: no ERC8004_AGENT_ID => inactive", async () => {
  const records = await fullProfileRecords();
  const res = await readEnsMandate({ ...baseOpts, agentId: undefined, reader: fakeReader(records), cache: new Map() });
  assert.equal(res.mandate.active, false);
  assert.equal(res.ensip25Key, "");
});

test("kill-switch: parity.paused=true => inactive", async () => {
  const records = await fullProfileRecords();
  records.texts!["parity.paused"] = "true";
  const res = await readEnsMandate({ ...baseOpts, reader: fakeReader(records), cache: new Map() });
  assert.equal(res.mandate.active, false);
  assert.equal(res.mandate.revoked, false);
});

test("RPC failure with no cache => unavailable, inactive, zero limits", async () => {
  const res = await readEnsMandate({ ...baseOpts, reader: fakeReader({}, { fail: () => true }), cache: new Map() });
  assert.equal(res.source, "unavailable");
  assert.equal(res.mandate.active, false);
  assert.equal(res.mandate.maxNotionalUsd, 0);
  assert.deepEqual(res.mandate.allowedPools, []);
  assert.equal(res.profile, null);
});

test("RPC failure within staleness window => cached; beyond it => unavailable", async () => {
  const records = await fullProfileRecords();
  const cache = new Map();
  let now = NOW_MS;
  let failing = false;
  const reader = fakeReader(records, { fail: () => failing });
  const opts = { ...baseOpts, reader, cache, now: () => now, maxStalenessMs: 300_000 };

  const first = await readEnsMandate(opts);
  assert.equal(first.source, "mainnet-live");
  assert.equal(first.mandate.active, true);

  failing = true;
  now = NOW_MS + 120_000;
  const cached = await readEnsMandate(opts);
  assert.equal(cached.source, "cached");
  assert.equal(cached.mandate.active, true);
  assert.equal(cached.readAtMs, NOW_MS);

  now = NOW_MS + 300_001;
  const stale = await readEnsMandate(opts);
  assert.equal(stale.source, "unavailable");
  assert.equal(stale.mandate.active, false);
});

test("fallback mode only when explicitly requested", async () => {
  const res = await readEnsMandate({ ...baseOpts, mode: undefined, env: { ENS_MANDATE_READ_MODE: "fallback" }, reader: fakeReader({}, { fail: () => true }) });
  assert.equal(res.source, "local-fallback");
  assert.equal(res.mandate.active, true);
  const live = await readEnsMandate({ ...baseOpts, mode: undefined, env: {}, reader: fakeReader({}, { fail: () => true }), cache: new Map() });
  assert.equal(live.source, "unavailable");
});

test("ENSv2 EAC delegation required: missing role => inactive, all roles => active", async () => {
  const records = await fullProfileRecords();
  const agent = AGENT.address;
  const res = await readEnsMandate({ ...baseOpts, requireEacDelegate: agent, reader: fakeReader(records), cache: new Map() });
  assert.equal(res.mandate.active, false);
  assert.match(res.reasons.join(" "), /EAC delegation/);

  records.roles = new Set(PARITY_MANDATE_KEYS.map((k: string) => `${textRecordResource(k)}:${agent.toLowerCase()}`));
  const ok = await readEnsMandate({ ...baseOpts, requireEacDelegate: agent, reader: fakeReader(records), cache: new Map() });
  assert.equal(ok.mandate.active, true, ok.reasons.join("; "));
});

test("misconfigured ENS_CHAIN fails closed", async () => {
  const res = await readEnsMandate({ ensName: NAME, env: { ENS_CHAIN: "goerli" } });
  assert.equal(res.source, "unavailable");
  assert.equal(res.mandate.active, false);
});

// ---------------------------------------------------------------------------
// Writers
// ---------------------------------------------------------------------------
test("resolver call encoding: PermissionedResolver uses DNS-encoded names; legacy resolver skips data records", () => {
  const set = { texts: [["parity.paused", "true"]] as Array<[string, string]>, datas: [["payment-preference", "0x00010000010100"]] as Array<[string, `0x${string}`]>, addrs: [] };
  const perm = encodeRecordCalls("permissioned", NAME, set);
  assert.equal(perm.calls.length, 2);
  const abi = parseAbi(["function setText(bytes name, string key, string value)"]);
  const d = decodeFunctionData({ abi, data: perm.calls[0] });
  assert.equal(d.args[0], toHex(packetToBytes(NAME)));
  const legacy = encodeRecordCalls("node", NAME, set);
  assert.equal(legacy.calls.length, 1);
  assert.equal(legacy.skipped.length, 1);
  assert.equal(RESOLVER_ROLES.ROLE_SET_TEXT, 16n);
});

test("profile records include Hedera ENSIP-11 address and ERC-8004 registration file is valid", () => {
  const set = buildAgentProfileRecords({ ensName: NAME, ensChainId: 1, hederaNetwork: "hedera:mainnet", hederaAccountId: "0.0.1234" });
  assert.deepEqual(set.addrs, [[BigInt(toCoinType(295)), "0x00000000000000000000000000000000000004d2"]]);
  const doc = buildErc8004Registration({ name: "Parity", description: "x", ensName: NAME, x402Url: "https://gw.example.org", registration: { chainId: 1, registry: MAINNET_8004, agentId: "7" } });
  assert.deepEqual(validateRegistrationFile(doc), []);
  assert.equal(doc.registrations[0].agentRegistry, `eip155:1:${MAINNET_8004}`);
  assert.ok(doc.services.some((s: { name: string; endpoint: string }) => s.name === "ENS" && s.endpoint === NAME));
});

test("VerifiableFactory proxy address prediction is deterministic per deployer + salt", () => {
  const args = { factoryAddress: ENS_CHAINS.mainnet.v2.verifiableFactory, proxyLogic: "0x8E77da0dAb32EfCc1C75e0Bd0e17680EBe0b1414" as const, deployer: AGENT.address, salt: 1n };
  const a = predictProxyAddress(args);
  assert.equal(a, predictProxyAddress(args));
  assert.notEqual(a, predictProxyAddress({ ...args, deployer: HEDERA_ECDSA.address }));
});
