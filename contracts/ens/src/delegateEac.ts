import { encodeFunctionData, getAddress, type Address } from "viem";
import { normalize } from "viem/ens";
import { createScriptContext, executePlan, log, resolveTargetResolver, runScript } from "./cli.js";
import { RESOLVER_ROLES } from "./constants.js";
import { textRecordResource } from "./mandate.js";
import { PARITY_MANDATE_KEYS } from "./profile.js";
import { encodeGrantTextSetter, encodeMulticall, PERMISSIONED_RESOLVER_ABI } from "./publish.js";

/**
 * ens:delegate [grant|revoke|check] [--dry-run]
 *
 * ENSv2 Enhanced Access Control on the name's PermissionedResolver (live on mainnet AND Sepolia):
 *   grant:  grantSetterRoles(setText(<name>, <key>, ""), agent)  for every parity.* key
 *           => agent holds ROLE_SET_TEXT on resource uint256(keccak256(key)) and can update ONLY
 *              those records (e.g. self-pause), never the ENSIP-25 / ENSIP-26 / payment records.
 *   revoke: revokeRoles(uint256(keccak256(key)), ROLE_SET_TEXT, agent)
 *   check:  hasRoles(...) for each key
 * All grants/revokes are batched into one resolver.multicall.
 *
 * CAVEAT (from the deployed PermissionedResolver source): setter roles are scoped by record key,
 * not by name: the agent can write those keys on every name served by THIS resolver instance.
 * ens:setup / ens:fleet therefore give each agent name its own resolver proxy.
 *
 * Env: ENS_SUBNAME, ENS_AGENT_ADDRESS (agent EVM key), ENS_DELEGATED_KEYS (comma list, default parity.*),
 *      ENS_OWNER_PRIVATE_KEY (resolver admin), ENS_RESOLVER_ADDRESS (optional).
 */
runScript(async () => {
  const ctx = createScriptContext();
  const env = process.env;
  const mode = ctx.args[0] ?? "grant";
  const ensName = normalize(env.ENS_SUBNAME ?? "");
  if (!ensName) throw new Error("Set ENS_SUBNAME");
  if (!env.ENS_AGENT_ADDRESS) throw new Error("Set ENS_AGENT_ADDRESS (the agent's EVM address)");
  const agent: Address = getAddress(env.ENS_AGENT_ADDRESS);
  const keys = env.ENS_DELEGATED_KEYS ? env.ENS_DELEGATED_KEYS.split(",").map((s) => s.trim()).filter(Boolean) : [...PARITY_MANDATE_KEYS];

  const { resolver, kind } = await resolveTargetResolver(ctx, ensName);
  if (kind !== "permissioned") {
    throw new Error(`Resolver ${resolver} is not an ENSv2 PermissionedResolver (kind=${kind}); EAC delegation needs one. Run ens:setup.`);
  }
  log(`mode=${mode} name=${ensName} resolver=${resolver} agent=${agent} keys=${keys.join(",")}`);

  const status = async () => {
    const code = await ctx.client.getCode({ address: resolver });
    if (!code || code === "0x") return keys.map(() => false);
    return Promise.all(
      keys.map((k) =>
        ctx.client.readContract({
          address: resolver,
          abi: PERMISSIONED_RESOLVER_ABI,
          functionName: "hasRoles",
          args: [textRecordResource(k), RESOLVER_ROLES.ROLE_SET_TEXT, agent],
        })
      )
    );
  };

  if (mode === "check") {
    const s = await status();
    keys.forEach((k, i) => log(`  ${s[i] ? "YES" : "no "} ROLE_SET_TEXT ${k}`));
    return;
  }
  let calls;
  if (mode === "grant") {
    calls = keys.map((k) => encodeGrantTextSetter(ensName, k, agent));
  } else if (mode === "revoke") {
    calls = keys.map((k) =>
      encodeFunctionData({ abi: PERMISSIONED_RESOLVER_ABI, functionName: "revokeRoles", args: [textRecordResource(k), RESOLVER_ROLES.ROLE_SET_TEXT, agent] })
    );
  } else {
    throw new Error(`unknown mode "${mode}" (grant|revoke|check)`);
  }
  await executePlan(ctx, [{ to: resolver, data: encodeMulticall(calls), description: `${mode} ROLE_SET_TEXT on ${keys.length} keys for ${agent}` }]);
  if (!ctx.dryRun) {
    const s = await status();
    keys.forEach((k, i) => log(`  ${s[i] ? "YES" : "no "} ROLE_SET_TEXT ${k}`));
  }
});
