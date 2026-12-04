import { type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { normalize } from "viem/ens";
import { createScriptContext, executePlan, log, planRecordWrite, printRecordSet, resolveTargetResolver, runScript } from "./cli.js";
import { formatEnsip25Key } from "./mandate.js";
import { ensip25FromEnv, mandateFromEnv, mandateTextRecords, type EnsRecordSet } from "./publish.js";

/**
 * ens:set-mandate <activate|pause|resume|revoke> [--as-agent] [--dry-run]
 *   activate: ENSIP-25 record "1" + parity.* limits from env, paused=false, revoked=false
 *   pause:    parity.paused=true   (kill-switch; the agent stops trading on its next ENS read)
 *   resume:   parity.paused=false
 *   revoke:   parity.revoked=true  (permanent stop until re-activated)
 * All writes go through a single resolver.multicall transaction.
 * --as-agent signs with ENS_AGENT_PRIVATE_KEY, using rights delegated by ens:delegate (ENSv2 EAC);
 * the agent can only touch parity.* keys, so "activate" as agent skips the ENSIP-25 record.
 */
runScript(async () => {
  const asAgent = process.argv.includes("--as-agent");
  const ctx = createScriptContext(asAgent ? { keyEnv: "ENS_AGENT_PRIVATE_KEY", addressEnv: "ENS_AGENT_ADDRESS" } : {});
  const env = process.env;
  const mode = ctx.args[0] ?? "activate";
  const ensName = normalize(env.ENS_SUBNAME ?? "");
  if (!ensName) throw new Error("Set ENS_SUBNAME");

  const set: EnsRecordSet = { texts: [], datas: [], addrs: [] };
  switch (mode) {
    case "activate": {
      const e25 = ensip25FromEnv(env);
      if (!e25) throw new Error("ERC8004_AGENT_ID is required to activate (ENSIP-25 verification)");
      if (!asAgent) set.texts.push([formatEnsip25Key(e25.chainId, e25.registry, e25.agentId), "1"]);
      set.texts.push(...mandateTextRecords({ ...mandateFromEnv(env), paused: false, revoked: false }));
      if (env.HEDERA_OPERATOR_ID && env.HEDERA_OPERATOR_ID !== "0.0.xxxxx") set.texts.push(["parity.hederaAccount", env.HEDERA_OPERATOR_ID]);
      break;
    }
    case "pause":
      set.texts.push(...mandateTextRecords({ paused: true }));
      break;
    case "resume":
      set.texts.push(...mandateTextRecords({ paused: false }));
      break;
    case "revoke":
      set.texts.push(...mandateTextRecords({ revoked: true }));
      break;
    default:
      throw new Error(`unknown mode "${mode}" (activate|pause|resume|revoke)`);
  }
  if (asAgent && env.ENS_AGENT_PRIVATE_KEY) log(`signing as agent ${privateKeyToAccount(env.ENS_AGENT_PRIVATE_KEY as Hex).address}`);
  const { resolver, kind } = await resolveTargetResolver(ctx, ensName);
  log(`mode=${mode} name=${ensName} chain=${ctx.chain.name} resolver=${resolver} kind=${kind}`);
  printRecordSet(set);
  const { tx } = planRecordWrite(resolver, kind, ensName, set, `set-mandate ${mode}`);
  await executePlan(ctx, tx ? [tx] : []);
});
