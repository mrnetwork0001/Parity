import { readFileSync, existsSync } from "node:fs";
import { getAddress, namehash, type Address } from "viem";
import { normalize } from "viem/ens";
import { createScriptContext, executePlan, log, planRecordWrite, printRecordSet, resolveTargetResolver, runScript } from "./cli.js";
import { ERC8004_IDENTITY_REGISTRIES } from "./constants.js";
import { planSubnameSetup, type PlannedTx } from "./ensv2.js";
import { hederaNetworkFromEnv } from "./hedera.js";
import { PARITY_KEYS } from "./profile.js";
import { buildAgentProfileRecords, paymentPreferencesFromEnv, type EnsRecordSet } from "./publish.js";

/**
 * ens:fleet [--dry-run]: spawn fleet subnames under the desk (e.g. quote.desk.parity-vault.eth),
 * each with its OWN PermissionedResolver (so EAC grants stay per-agent) and its own ENSIP-26
 * profile, then advertise the fleet on the desk via parity.fleet.
 *
 * ENS_FLEET_JSON: inline JSON or a path to a JSON file:
 *   [{ "label": "quote", "address": "0x...", "role": "x402 quote server",
 *      "description": "...", "endpoints": { "x402": "https://.../x402/toxicity-quote" },
 *      "agentId": "42" }]
 * Parent: ENS_FLEET_PARENT (default ENS_SUBNAME).
 */
interface FleetMember {
  label: string;
  address?: string;
  role?: string;
  description?: string;
  endpoints?: Record<string, string>;
  agentId?: string;
}

function loadFleet(raw: string | undefined): FleetMember[] {
  if (!raw) throw new Error("Set ENS_FLEET_JSON (inline JSON array or path to a JSON file)");
  const text = existsSync(raw) ? readFileSync(raw, "utf8") : raw;
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed) || parsed.some((m) => typeof m?.label !== "string")) throw new Error("ENS_FLEET_JSON must be an array of { label, ... }");
  return parsed as FleetMember[];
}

runScript(async () => {
  const ctx = createScriptContext();
  const env = process.env;
  const parent = normalize(env.ENS_FLEET_PARENT ?? env.ENS_SUBNAME ?? "");
  if (!parent) throw new Error("Set ENS_FLEET_PARENT or ENS_SUBNAME");
  const fleet = loadFleet(env.ENS_FLEET_JSON);
  const hederaNetwork = hederaNetworkFromEnv(env);
  const pay = paymentPreferencesFromEnv(env, hederaNetwork);
  const erc8004ChainId = Number(env.ERC8004_CHAIN_ID ?? 1);
  const registry = env.ERC8004_REGISTRY_ADDRESS || ERC8004_IDENTITY_REGISTRIES[erc8004ChainId];

  const txs: PlannedTx[] = [];
  const names: string[] = [];
  for (const m of fleet) {
    const owner: Address | undefined = m.address ? getAddress(m.address) : undefined;
    const plan = await planSubnameSetup(ctx.client, ctx.chain, {
      parentName: parent,
      label: m.label,
      sender: ctx.sender,
      subnameOwner: owner,
      // one resolver per fleet member: version = namehash(full name)
      resolverSaltVersion: BigInt(namehash(`${normalize(m.label)}.${parent}`)),
    });
    log(`${plan.fullName}: path=${plan.path} resolver=${plan.resolver}`);
    plan.notes.forEach((n) => log(`  ${n}`));
    txs.push(...plan.txs);
    const set = buildAgentProfileRecords({
      ensName: plan.fullName,
      ensChainId: ctx.chain.chainId,
      name: `Parity ${m.label}`,
      description: m.description ?? `Parity fleet agent "${m.label}" under ${parent}.`,
      endpoints: m.endpoints,
      ensip25: m.agentId && registry ? { chainId: erc8004ChainId, registry, agentId: m.agentId } : null,
      address: owner,
      hederaNetwork,
      paymentPreferences: pay,
      role: m.role ?? m.label,
      agentContext: JSON.stringify({ name: `Parity ${m.label}`, ens: plan.fullName, parent, role: m.role ?? m.label, endpoints: m.endpoints ?? {} }),
    });
    printRecordSet(set);
    // New resolvers are PermissionedResolvers; existing ones are detected.
    const kind = plan.txs.some((t) => t.description.startsWith("deploy PermissionedResolver"))
      ? "permissioned"
      : (await resolveTargetResolver(ctx, plan.fullName, plan.resolver)).kind;
    const { tx } = planRecordWrite(plan.resolver, kind, plan.fullName, set, `profile ${plan.fullName}`);
    if (tx) txs.push(tx);
    names.push(plan.fullName);
  }

  // Advertise the fleet on the desk name.
  const desk = await resolveTargetResolver(ctx, parent);
  const deskSet: EnsRecordSet = { texts: [[PARITY_KEYS.fleet, names.join(",")]], datas: [], addrs: [] };
  const { tx } = planRecordWrite(desk.resolver, desk.kind, parent, deskSet, `advertise fleet on ${parent}`);
  if (tx) txs.push(tx);
  await executePlan(ctx, txs);
  log(`fleet: ${names.join(", ")}`);
});
