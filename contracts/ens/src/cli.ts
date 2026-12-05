import "./env.js";
import { createWalletClient, formatGwei, getAddress, http, parseGwei, type Address, type Hex, type PublicClient, type WalletClient } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { ENS_CHAINS, type EnsChainConfig } from "./constants.js";
import { resolveEnsConfig } from "./mandate.js";
import { createEnsPublicClient, createViemEnsReader, viemChainFor } from "./reader.js";
import type { PlannedTx } from "./ensv2.js";
import { normalize } from "viem/ens";
import { detectResolverKind, encodeMulticall, encodeRecordCalls, type EnsRecordSet, type ResolverKind } from "./publish.js";

/**
 * Shared plumbing for the ens:* scripts.
 * - Dry run (`--dry-run` or ENS_DRY_RUN=true): nothing is signed or sent; planned txs are printed.
 *   The sender address comes from ENS_OWNER_ADDRESS (or the key, if present).
 * - Live: ENS_OWNER_PRIVATE_KEY signs on the configured ENS chain (ENS_CHAIN, ENS_RPC_URL).
 */
export interface ScriptContext {
  chain: EnsChainConfig;
  rpcUrl: string;
  client: PublicClient;
  wallet: WalletClient | null;
  account: PrivateKeyAccount | null;
  sender: Address;
  dryRun: boolean;
  args: string[];
}

export function isDryRun(argv = process.argv, env = process.env): boolean {
  return argv.includes("--dry-run") || env.ENS_DRY_RUN === "true";
}

export function positionalArgs(argv = process.argv): string[] {
  return argv.slice(2).filter((a) => !a.startsWith("--"));
}

export function createScriptContext(opts: { keyEnv?: string; addressEnv?: string } = {}): ScriptContext {
  const env = process.env;
  const cfg = resolveEnsConfig();
  const chain = ENS_CHAINS[cfg.chain];
  const dryRun = isDryRun();
  const keyEnv = opts.keyEnv ?? "ENS_OWNER_PRIVATE_KEY";
  const addressEnv = opts.addressEnv ?? "ENS_OWNER_ADDRESS";
  const key = env[keyEnv] as Hex | undefined;
  const account = key ? privateKeyToAccount(key) : null;
  const senderRaw = account?.address ?? env[addressEnv];
  if (!senderRaw) {
    throw new Error(
      dryRun ? `Dry run needs ${addressEnv} (or ${keyEnv}) to know the sender.` : `Set ${keyEnv} to broadcast (or pass --dry-run with ${addressEnv}).`
    );
  }
  if (!dryRun && !account) throw new Error(`Set ${keyEnv} to broadcast, or pass --dry-run.`);
  const client = createEnsPublicClient(cfg.chain, cfg.rpcUrl, 20_000);
  const wallet = account && !dryRun ? createWalletClient({ account, chain: viemChainFor(cfg.chain), transport: http(cfg.rpcUrl) }) : null;
  return { chain, rpcUrl: cfg.rpcUrl, client, wallet, account, sender: getAddress(senderRaw), dryRun, args: positionalArgs() };
}

export function log(msg: string): void {
  console.log(`[parity-ens] ${msg}`);
}

/** Gas limit as a percentage of the estimate: ENS_GAS_MARGIN_PCT, default 120. */
function gasMarginPct(): number {
  const pct = Number(process.env.ENS_GAS_MARGIN_PCT ?? 120);
  return Number.isFinite(pct) && pct >= 100 ? pct : 120;
}

/**
 * Optional fee caps. viem's default maxFeePerGas is about 2x the base fee, and the node checks
 * gas limit x maxFeePerGas against the balance, so a large multicall can be refused from a wallet that
 * holds well over its real cost. ENS_MAX_FEE_GWEI caps maxFeePerGas (a tx waits if the base fee rises
 * above it); ENS_PRIORITY_FEE_GWEI sets the tip (default 0.05 when a cap is set).
 */
async function feeCaps(ctx: ScriptContext): Promise<{ maxFeePerGas?: bigint; maxPriorityFeePerGas?: bigint }> {
  const cap = process.env.ENS_MAX_FEE_GWEI;
  if (!cap) return {};
  const maxFeePerGas = parseGwei(cap);
  const tip = parseGwei(process.env.ENS_PRIORITY_FEE_GWEI ?? "0.05");
  const block = await ctx.client.getBlock();
  if (block.baseFeePerGas && block.baseFeePerGas + tip > maxFeePerGas) {
    log(`note: base fee ${formatGwei(block.baseFeePerGas)} gwei is above the ${cap} gwei cap; the tx waits until it drops`);
  }
  return { maxFeePerGas, maxPriorityFeePerGas: tip < maxFeePerGas ? tip : maxFeePerGas };
}

/** Send planned txs sequentially (waiting for each receipt), or print them in dry-run mode. */
export async function executePlan(ctx: ScriptContext, txs: PlannedTx[]): Promise<Hex[]> {
  const hashes: Hex[] = [];
  if (txs.length === 0) {
    log("nothing to do");
    return hashes;
  }
  for (const [i, tx] of txs.entries()) {
    if (ctx.dryRun || !ctx.wallet || !ctx.account) {
      log(`[dry-run ${i + 1}/${txs.length}] ${tx.description}`);
      log(`    to=${tx.to}`);
      log(`    data=${tx.data.length > 202 ? `${tx.data.slice(0, 202)}... (${(tx.data.length - 2) / 2} bytes)` : tx.data}`);
      continue;
    }
    const gas = await ctx.client.estimateGas({ account: ctx.account.address, to: tx.to, data: tx.data });
    const hash = await ctx.wallet.sendTransaction({
      account: ctx.account,
      chain: ctx.wallet.chain,
      to: tx.to,
      data: tx.data,
      gas: (gas * BigInt(Math.round(gasMarginPct() * 100))) / 10_000n,
      ...(await feeCaps(ctx)),
    });
    log(`[${i + 1}/${txs.length}] ${tx.description} tx=${hash}`);
    const receipt = await ctx.client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`tx ${hash} reverted`);
    hashes.push(hash);
  }
  return hashes;
}

export function runScript(main: () => Promise<void>): void {
  main().catch((err) => {
    console.error("[parity-ens] failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

/**
 * Find the resolver to write to: ENS_RESOLVER_ADDRESS, else the name's current resolver.
 * Kind is detected on-chain; a not-yet-deployed resolver (dry run after ens:setup planning)
 * is assumed to be a PermissionedResolver unless ENS_RESOLVER_KIND says otherwise.
 */
export async function resolveTargetResolver(
  ctx: ScriptContext,
  ensName: string,
  override?: Address
): Promise<{ resolver: Address; kind: ResolverKind }> {
  const fromEnv = override ?? (process.env.ENS_RESOLVER_ADDRESS ? getAddress(process.env.ENS_RESOLVER_ADDRESS) : undefined);
  const resolver = fromEnv ?? (await createViemEnsReader(ctx.client).getResolver(normalize(ensName)));
  if (!resolver || resolver === "0x0000000000000000000000000000000000000000") {
    throw new Error(`${ensName} has no resolver on ${ctx.chain.name}. Run ens:setup first or set ENS_RESOLVER_ADDRESS.`);
  }
  const forced = process.env.ENS_RESOLVER_KIND as ResolverKind | undefined;
  if (forced) return { resolver, kind: forced };
  const code = await ctx.client.getCode({ address: resolver });
  if (!code || code === "0x") {
    if (!ctx.dryRun) throw new Error(`Resolver ${resolver} has no code`);
    log(`resolver ${resolver} not deployed yet (dry run): assuming ENSv2 PermissionedResolver`);
    return { resolver, kind: "permissioned" };
  }
  return { resolver, kind: await detectResolverKind(ctx.client, resolver) };
}

export function planRecordWrite(resolver: Address, kind: ResolverKind, ensName: string, set: EnsRecordSet, label: string): { tx: PlannedTx | null; skipped: string[] } {
  const { calls, skipped } = encodeRecordCalls(kind, ensName, set);
  for (const s of skipped) log(`SKIPPED ${s}`);
  if (calls.length === 0) return { tx: null, skipped };
  return {
    tx: {
      to: resolver,
      data: encodeMulticall(calls),
      description: `${label}: resolver.multicall(${calls.length} setters) on ${ensName} [${kind}]`,
    },
    skipped,
  };
}

export function printRecordSet(set: EnsRecordSet): void {
  for (const [k, v] of set.texts) log(`  text  ${k} = ${v.length > 120 ? `${v.slice(0, 117)}...` : v}`);
  for (const [k, v] of set.datas) log(`  data  ${k} = ${v.length > 90 ? `${v.slice(0, 87)}...` : v}`);
  for (const [c, a] of set.addrs) log(`  addr  coinType ${c} = ${a}`);
}
