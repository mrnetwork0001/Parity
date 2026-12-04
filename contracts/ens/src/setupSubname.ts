import { getAddress } from "viem";
import { normalize } from "viem/ens";
import { createScriptContext, executePlan, log, runScript } from "./cli.js";
import { planSubnameSetup } from "./ensv2.js";

/**
 * ens:setup: create the agent subname (e.g. desk.<parent>.eth) under a parent you own, pointing
 * at an ENSv2 PermissionedResolver (deployed for you if ENS_RESOLVER_ADDRESS is not set).
 *
 * Env: ENS_CHAIN, ENS_RPC_URL, ENS_SUBNAME (full name, e.g. desk.parity-vault.eth) or
 *      ENS_PARENT_NAME + ENS_SUBNAME_LABEL, ENS_OWNER_PRIVATE_KEY (or ENS_OWNER_ADDRESS with --dry-run),
 *      ENS_SUBNAME_OWNER (default: sender), ENS_RESOLVER_ADDRESS, ENS_RESOLVER_SALT_VERSION (default 0),
 *      ENS_REGISTRY_SALT_VERSION (default 0), ENS_SUBNAME_EXPIRY (unix seconds; default parent expiry).
 */
runScript(async () => {
  const ctx = createScriptContext();
  const env = process.env;
  const full = ctx.args[0] ?? env.ENS_SUBNAME ?? (env.ENS_PARENT_NAME && env.ENS_SUBNAME_LABEL ? `${env.ENS_SUBNAME_LABEL}.${env.ENS_PARENT_NAME}` : undefined);
  if (!full) throw new Error("Set ENS_SUBNAME (e.g. desk.parity-vault.eth)");
  const [label, ...rest] = normalize(full).split(".");
  const parentName = rest.join(".");
  if (!parentName.includes(".")) throw new Error(`${full} must be a subname of a registered name (e.g. desk.parity-vault.eth)`);

  log(`chain=${ctx.chain.name} sender=${ctx.sender} dryRun=${ctx.dryRun}`);
  const plan = await planSubnameSetup(ctx.client, ctx.chain, {
    parentName,
    label,
    sender: ctx.sender,
    subnameOwner: env.ENS_SUBNAME_OWNER ? getAddress(env.ENS_SUBNAME_OWNER) : undefined,
    resolver: env.ENS_RESOLVER_ADDRESS ? getAddress(env.ENS_RESOLVER_ADDRESS) : undefined,
    resolverSaltVersion: BigInt(env.ENS_RESOLVER_SALT_VERSION ?? 0),
    registrySaltVersion: BigInt(env.ENS_REGISTRY_SALT_VERSION ?? 0),
    expiry: env.ENS_SUBNAME_EXPIRY ? BigInt(env.ENS_SUBNAME_EXPIRY) : undefined,
  });
  log(`path=${plan.path} name=${plan.fullName}`);
  plan.notes.forEach((n) => log(n));
  await executePlan(ctx, plan.txs);
  log("Add to .env:");
  console.log(`ENS_SUBNAME=${plan.fullName}`);
  console.log(`ENS_RESOLVER_ADDRESS=${plan.resolver}`);
  if (plan.subregistry) console.log(`# parent subregistry (UserRegistry): ${plan.subregistry}`);
  log("Next: pnpm --filter @parity/ens ens:publish");
});
