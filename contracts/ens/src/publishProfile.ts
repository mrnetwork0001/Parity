import { getAddress, namehash, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { normalize } from "viem/ens";
import { createScriptContext, executePlan, log, planRecordWrite, printRecordSet, resolveTargetResolver, runScript } from "./cli.js";
import { signAccountConsent } from "./ensip28.js";
import { hederaEvmChainId, hederaNetworkFromEnv } from "./hedera.js";
import { buildAgentProfileRecords, profileInputFromEnv, type OwnedAccountProof } from "./publish.js";

/**
 * ens:publish: write the full agent profile in ONE transaction (resolver.multicall):
 *   ENSIP-5   description, url, avatar
 *   ENSIP-25  agent-registration[<erc7930 registry>][<agentId>] = "1"
 *   ENSIP-26  agent-context, agent-endpoint[x402|ucp|web|mcp|a2a]
 *   ENSIP-28  accounts[<chain>], accounts[<chain>][<account>], accounts-chains (data records)
 *   ENSIP-31  payment-preference (data record)
 *   ENSIP-1/11 addr(60) = agent EVM address, addr(0x80000000|295) = Hedera EVM address
 *   parity.*  risk mandate (pass --no-mandate to leave the mandate untouched)
 *
 * ENSIP-28 consent signatures are produced locally when the keys are present:
 *   ENS_AGENT_PRIVATE_KEY  -> lists the agent's EVM key on the ENS chain
 *   HEDERA_EVM_PRIVATE_KEY -> lists the Hedera account's ECDSA EVM address on 295/296
 *   ENSIP28_CONSENT_TTL_DAYS (default 180, max 730)
 */
runScript(async () => {
  const ctx = createScriptContext();
  const env = process.env;
  const ensName = normalize(ctx.args[0] ?? env.ENS_SUBNAME ?? "");
  if (!ensName) throw new Error("Set ENS_SUBNAME");
  const includeMandate = !process.argv.includes("--no-mandate");
  const node = namehash(ensName);
  const ensChainId = ctx.chain.chainId;
  const ttlDays = Number(env.ENSIP28_CONSENT_TTL_DAYS ?? 180);
  if (!(ttlDays > 0 && ttlDays <= 730)) throw new Error("ENSIP28_CONSENT_TTL_DAYS must be in (0, 730]");
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + Math.floor(ttlDays * 86400));

  const owned: OwnedAccountProof[] = [];
  let agentAddress: Address | undefined = env.ENS_AGENT_ADDRESS ? getAddress(env.ENS_AGENT_ADDRESS) : undefined;
  if (env.ENS_AGENT_PRIVATE_KEY) {
    const agent = privateKeyToAccount(env.ENS_AGENT_PRIVATE_KEY as Hex);
    agentAddress = agent.address;
    const p = await signAccountConsent(agent, { node, ensChainId, accountChainId: ensChainId, expiresAt });
    owned.push({ chainId: ensChainId, account: agent.address, proof: p.value });
  } else if (agentAddress) {
    log("ENS_AGENT_PRIVATE_KEY not set: agent address published as addr(60) only (no ENSIP-28 consent).");
  }
  const hederaNetwork = hederaNetworkFromEnv(env);
  if (env.HEDERA_EVM_PRIVATE_KEY) {
    const h = privateKeyToAccount(env.HEDERA_EVM_PRIVATE_KEY as Hex);
    const chainId = hederaEvmChainId(hederaNetwork);
    const p = await signAccountConsent(h, { node, ensChainId, accountChainId: chainId, expiresAt });
    owned.push({ chainId, account: h.address, proof: p.value });
  } else {
    log("HEDERA_EVM_PRIVATE_KEY not set: Hedera account not listed under ENSIP-28 (Ed25519 accounts cannot sign the consent).");
  }

  const input = profileInputFromEnv(env, ensName, ensChainId, { ownedAccounts: owned, agentAddress, includeMandate });
  if (!input.ensip25) log("WARNING: ERC8004_AGENT_ID not set: no ENSIP-25 record => the mandate will stay INACTIVE (fail-closed). Run ens:register-erc8004 first.");
  for (const [proto, url] of Object.entries(input.endpoints ?? {})) {
    if (url && /localhost|127\.0\.0\.1/.test(url) && ctx.chain.name === "mainnet") log(`WARNING: agent-endpoint[${proto}] is ${url}: not reachable by other agents.`);
  }
  const set = buildAgentProfileRecords(input);
  const { resolver, kind } = await resolveTargetResolver(ctx, ensName);
  log(`name=${ensName} chain=${ctx.chain.name} resolver=${resolver} kind=${kind} sender=${ctx.sender}`);
  printRecordSet(set);
  const { tx } = planRecordWrite(resolver, kind, ensName, set, "publish profile");
  await executePlan(ctx, tx ? [tx] : []);
  log(`Verify: pnpm --filter @parity/ens ens:inspect ${ensName}`);
});
