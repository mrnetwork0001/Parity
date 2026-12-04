#!/usr/bin/env node
/**
 * Demo "counterparty trader agent": another team's agent that buys Parity's pre-trade clearance
 * before swapping on SaucerSwap, then claims Parity's slippage guarantee.
 *
 * It drives Hedera Agent Kit v4 directly (HederaAgentAPI.run), so no LLM key is needed. An LLM
 * agent loads the same plugins and makes the same tool calls.
 *
 *   pnpm --filter @parity/hedera-agent-kit-plugin demo:buyer                 # dry run: never swaps
 *   pnpm --filter @parity/hedera-agent-kit-plugin demo:buyer -- --execute    # real mainnet swap
 *
 * Flags: --execute  --side SELL_HBAR|BUY_HBAR  --amount 1  --max-slippage-bps 100
 *        --max-payment-usd 0.25  --wait-ms 6000
 *
 * Env: BUYER_ACCOUNT_ID, BUYER_PRIVATE_KEY, PARITY_GATEWAY_URL (default http://localhost:4020),
 *      HEDERA_NETWORK (mainnet | testnet, default mainnet), SAUCERSWAP_API_KEY (needed for --execute).
 */
import { parseArgs } from "node:util";
import { Client, PrivateKey } from "@hiero-ledger/sdk";
import { AgentMode, HederaAgentAPI, ToolDiscovery } from "@hashgraph/hedera-agent-kit";
import { saucerSwapPlugin, saucerSwapPluginToolNames } from "saucer-swap-plugin";
import { createParityPlugin, parityPluginToolNames } from "@parity/hedera-agent-kit-plugin";

type ToolOutput = { raw?: Record<string, any>; humanMessage?: string };

// `pnpm run demo:buyer -- --execute` forwards the literal "--"; drop it so the flags still parse.
const argv = process.argv.slice(2);
if (argv[0] === "--") argv.shift();

const { values: args } = parseArgs({
  args: argv,
  options: {
    execute: { type: "boolean", default: false },
    side: { type: "string", default: "SELL_HBAR" },
    amount: { type: "string", default: "1" },
    "max-slippage-bps": { type: "string", default: "100" },
    "max-payment-usd": { type: "string", default: "0.25" },
    "wait-ms": { type: "string", default: "6000" },
  },
  allowPositionals: true,
});

const network = (process.env.HEDERA_NETWORK ?? "mainnet").toLowerCase() === "testnet" ? "testnet" : "mainnet";
const gatewayUrl = process.env.PARITY_GATEWAY_URL ?? "http://localhost:4020";
const accountId = process.env.BUYER_ACCOUNT_ID;
const rawKey = process.env.BUYER_PRIVATE_KEY;
const side = args.side === "BUY_HBAR" ? "BUY_HBAR" : "SELL_HBAR";
const amountIn = Number(args.amount);
const maxSlippageBps = Number(args["max-slippage-bps"]);
const maxPaymentUsd = Number(args["max-payment-usd"]);
const waitMs = Number(args["wait-ms"]);

let stepNo = 0;
const step = (title: string) => console.log(`\n[${++stepNo}] ${title}`);
const indent = (text = "") => text.split("\n").map((l) => `    ${l}`).join("\n");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function parseKey(raw: string): PrivateKey {
  const trimmed = raw.trim();
  if (trimmed.startsWith("0x") || /^[0-9a-fA-F]{64}$/.test(trimmed)) return PrivateKey.fromStringECDSA(trimmed.replace(/^0x/, ""));
  return PrivateKey.fromStringDer(trimmed);
}

async function run(api: HederaAgentAPI, method: string, params: Record<string, unknown>): Promise<ToolOutput> {
  console.log(indent(`-> ${method} ${JSON.stringify(params)}`));
  const out = JSON.parse(await api.run(method, params)) as ToolOutput;
  console.log(indent(out.humanMessage ?? JSON.stringify(out.raw)));
  return out;
}

async function main(): Promise<void> {
  if (!Number.isFinite(amountIn) || amountIn <= 0) throw new Error("--amount must be a positive number");
  if (!Number.isInteger(maxSlippageBps) || maxSlippageBps <= 0) throw new Error("--max-slippage-bps must be a positive integer");

  const hasKeys = Boolean(accountId && rawKey);
  console.log("Parity buyer-agent demo");
  console.log(indent(`gateway   ${gatewayUrl}`));
  console.log(indent(`network   hedera:${network}`));
  console.log(indent(`buyer     ${accountId ?? "(none: set BUYER_ACCOUNT_ID / BUYER_PRIVATE_KEY to pay)"}`));
  console.log(indent(`trade     ${side} ${amountIn} ${side === "SELL_HBAR" ? "HBAR" : "USDC"}, max ${maxSlippageBps} bps`));
  console.log(indent(`mode      ${args.execute ? "EXECUTE (real swap)" : "dry run (no swap)"}; spend cap $${maxPaymentUsd}/call`));

  if (args.execute && !hasKeys) throw new Error("--execute needs BUYER_ACCOUNT_ID and BUYER_PRIVATE_KEY");
  if (args.execute && !process.env.SAUCERSWAP_API_KEY) throw new Error("--execute needs SAUCERSWAP_API_KEY for swap_v2_tool");

  // One Hedera account both pays Parity and signs the swap: the guarantee requires it.
  const client = network === "mainnet" ? Client.forMainnet() : Client.forTestnet();
  if (hasKeys) client.setOperator(accountId!, parseKey(rawKey!));

  const parityPlugin = createParityPlugin({
    gatewayUrl,
    network: `hedera:${network}`,
    maxPaymentUsd,
    callerAgentId: "parity-demo-buyer",
    ...(hasKeys ? { payer: { accountId: accountId!, privateKey: rawKey! } } : {}),
  });

  const configuration = {
    plugins: [saucerSwapPlugin, parityPlugin],
    context: { accountId, mode: AgentMode.AUTONOMOUS },
  };
  const tools = ToolDiscovery.createFromConfiguration(configuration).getAllTools(configuration.context, configuration);
  const api = new HederaAgentAPI(client, configuration.context, tools);
  console.log(indent(`agent kit loaded ${api.listTools().length} tools: ${api.listTools().map((t) => t.method).join(", ")}`));

  try {
    step("Discover Parity (free)");
    const card = await run(api, parityPluginToolNames.GET_AGENT_CARD_TOOL, {});
    if (card.raw?.status === "ERROR") {
      console.log(`\nStopping: Parity is not reachable at ${gatewayUrl}.`);
      return;
    }

    step("Buy a pre-trade clearance (paid over x402)");
    const check = await run(api, parityPluginToolNames.CHECK_SWAP_SAFETY_TOOL, {
      side,
      amountIn,
      maxSlippageBps,
    });
    if (check.raw?.status === "ERROR") {
      console.log("\nStopping: the clearance could not be bought.");
      return;
    }
    if (!check.raw?.cleared) {
      console.log("\nStopping: Parity did not clear this trade, so the agent does not swap.");
      return;
    }
    const clearanceId: string = check.raw.clearanceId;
    const swapParams: Record<string, unknown> = check.raw.executeWith.params;

    step(`Execute the cleared swap with ${saucerSwapPluginToolNames.SWAP_V2_TOOL}`);
    if (!args.execute) {
      console.log(indent(`DRY RUN: would call ${saucerSwapPluginToolNames.SWAP_V2_TOOL} ${JSON.stringify(swapParams)}`));
      console.log(indent(`then claim with ${parityPluginToolNames.CLAIM_GUARANTEE_TOOL} { clearanceId: "${clearanceId}", transactionId }.`));
      console.log(indent("Re-run with --execute to swap on-chain."));
      return;
    }
    const swap = await run(api, saucerSwapPluginToolNames.SWAP_V2_TOOL, swapParams);
    const transactionId: string | undefined = swap.raw?.transactionId || undefined;
    if (!transactionId || swap.raw?.error) {
      console.log("\nStopping: the swap failed, so there is nothing to claim.");
      return;
    }

    step(`Wait ${waitMs / 1000}s for the Mirror Node to index ${transactionId}`);
    await sleep(waitMs);

    step("Claim the slippage guarantee (free)");
    const claim = await run(api, parityPluginToolNames.CLAIM_GUARANTEE_TOOL, { clearanceId, transactionId });
    const status = claim.raw?.claim?.status ?? claim.raw?.status;
    console.log(`\nDone. Clearance ${clearanceId} -> ${status}.`);
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error("\n[buyer-agent] error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
