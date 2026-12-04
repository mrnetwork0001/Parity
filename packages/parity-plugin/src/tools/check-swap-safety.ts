import { TOOL_TYPE, type Context } from "@hashgraph/hedera-agent-kit";
import type { Client } from "@hiero-ledger/sdk";
import { HEDERA_MAINNET_USDC, HEDERA_TESTNET_USDC } from "@x402/hedera";
import { z } from "zod";
import type { HederaNetwork, ProtectedExecuteResponse, SwapSide } from "../types.js";
import { fmtTime, fmtUsd, paymentLine, ParityBaseTool, type ParityToolDeps, type ParityToolResult } from "./base.js";
import { PARITY_CHECK_SWAP_SAFETY_TOOL, PARITY_CLAIM_GUARANTEE_TOOL } from "./names.js";

/** SaucerSwap `swap_v2_tool` method name (saucer-swap-plugin). */
export const SAUCERSWAP_SWAP_V2_TOOL = "swap_v2_tool";

export const checkSwapSafetyParameters = () =>
  z.object({
    side: z
      .enum(["SELL_HBAR", "BUY_HBAR"])
      .describe('"SELL_HBAR" = HBAR in, USDC out. "BUY_HBAR" = USDC in, HBAR out.'),
    amountIn: z
      .number()
      .positive()
      .max(10_000_000)
      .describe("Input amount in display units: HBAR for SELL_HBAR, USDC for BUY_HBAR (10 = 10 HBAR)."),
    maxSlippageBps: z
      .number()
      .int()
      .min(1)
      .max(5_000)
      .describe(
        "Most all-in slippage you accept vs the pool mid, in basis points (100 = 1%). Includes the LP fee, so 50-150 is typical."
      ),
    callerAgentId: z
      .string()
      .min(1)
      .max(128)
      .optional()
      .describe("Optional: your agent's name or id, written to Parity's audit log."),
  });
export type CheckSwapSafetyParams = z.infer<ReturnType<typeof checkSwapSafetyParameters>>;

export const checkSwapSafetyDescription = (deps: ParityToolDeps) => `
PAID: costs a small USDC fee per call (dynamic, typically about $0.025), paid automatically over
x402 on Hedera. This agent refuses to pay more than ${fmtUsd(deps.parity.maxPaymentUsd)} for one call.

Pre-trade clearance for an HBAR<->USDC swap on SaucerSwap V2, backed by a slippage guarantee.
Call this BEFORE executing a swap (for example with ${SAUCERSWAP_SWAP_V2_TOOL}).

Returns: cleared (true/false), reasons, a clearanceId, the expected all-in cost (LP fee + price
impact), the toxicity regime, a recommended split count, and the guarantee terms.

If cleared:
1. Execute exactly the cleared swap (same side and amountIn) from the paying account
   ${deps.parity.payerAccountId ?? "(the configured payer)"} before the guarantee expires. The result
   includes ready-to-use ${SAUCERSWAP_SWAP_V2_TOOL} parameters.
2. Keep the transaction id the swap returns.
3. Wait about 6 seconds, then call ${PARITY_CLAIM_GUARANTEE_TOOL} with the clearanceId and that transaction id.
   If realized slippage versus the pool mid at clearance time exceeded maxSlippageBps, Parity refunds
   the fee on-chain in USDC. Otherwise the claim is recorded as honored. Claiming is free.

If NOT cleared: do not execute the swap as specified. Follow the reasons: trade smaller, split it into
the recommended number of pieces, raise maxSlippageBps above the expected cost, or wait.

Parameters:
- side (str, required): "SELL_HBAR" (HBAR in, USDC out) or "BUY_HBAR" (USDC in, HBAR out).
- amountIn (number, required): input amount in display units: HBAR for SELL_HBAR, USDC for BUY_HBAR.
- maxSlippageBps (integer, required): the most all-in slippage you accept vs the pool mid, in bps (100 = 1%).
  It includes the pool's LP fee (often 15-30 bps), so values under about 40 rarely clear; 50-150 is typical.
- callerAgentId (str, optional): your agent's name or id, recorded in Parity's audit log.
`;

export function usdcTokenId(network: HederaNetwork): string {
  return network === "hedera:mainnet" ? HEDERA_MAINNET_USDC : HEDERA_TESTNET_USDC;
}

/** `swap_v2_tool` parameters for the cleared trade. */
export function swapParamsFor(side: SwapSide, amountIn: number, network: HederaNetwork) {
  const usdc = usdcTokenId(network);
  return side === "SELL_HBAR"
    ? { tokenIn: "HBAR", tokenOut: usdc, amountIn }
    : { tokenIn: usdc, tokenOut: "HBAR", amountIn };
}

export class CheckParitySwapSafetyTool extends ParityBaseTool<CheckSwapSafetyParams, CheckSwapSafetyParams> {
  method = PARITY_CHECK_SWAP_SAFETY_TOOL;
  name = "Check Swap Safety with Parity (paid, slippage-guaranteed)";
  description: string;
  parameters = checkSwapSafetyParameters();
  // Spends USDC, so policies that gate state-mutating tools should treat it as a transaction.
  override toolType = TOOL_TYPE.TRANSACTION;

  constructor(deps: ParityToolDeps, _context: Context = {}) {
    super(deps);
    this.description = checkSwapSafetyDescription(deps);
  }

  async normalizeParams(params: CheckSwapSafetyParams): Promise<CheckSwapSafetyParams> {
    const parsed = checkSwapSafetyParameters().parse(params ?? {});
    return { ...parsed, callerAgentId: parsed.callerAgentId ?? this.deps.callerAgentId };
  }

  async coreAction(params: CheckSwapSafetyParams, context: Context, client: Client): Promise<ParityToolResult> {
    const parity = this.deps.parity;
    const { data, payment, clearanceId } = await parity.checkSwapSafety({
      side: params.side,
      amountIn: params.amountIn,
      maxSlippageBps: params.maxSlippageBps,
      pair: "HBAR-USDC",
      ...(params.callerAgentId ? { callerAgentId: params.callerAgentId } : {}),
    });

    const warnings: string[] = [];
    const signer = operatorOf(client) ?? context?.accountId;
    if (parity.payerAccountId && signer && signer !== parity.payerAccountId) {
      warnings.push(
        `This agent's Hedera operator is ${signer}, but Parity was paid by ${parity.payerAccountId}. The guarantee only covers swaps signed by ${parity.payerAccountId}.`
      );
    }

    const cleared = Boolean(data?.cleared);
    const guarantee = data?.guarantee;
    const maxBps = guarantee?.maxSlippageBps ?? data?.clearance?.guaranteedMaxSlippageBps ?? params.maxSlippageBps;
    const validUntilMs = guarantee?.validUntilMs ?? data?.clearance?.expiresAtMs;
    const executeWith = cleared
      ? { tool: SAUCERSWAP_SWAP_V2_TOOL, params: swapParamsFor(params.side, params.amountIn, parity.network) }
      : null;
    const claimWith =
      cleared && clearanceId
        ? { tool: PARITY_CLAIM_GUARANTEE_TOOL, params: { clearanceId, transactionId: "<transaction id returned by the swap>" } }
        : null;

    const raw = {
      cleared,
      reasons: data?.reasons ?? [],
      clearanceId: clearanceId ?? null,
      guarantee: guarantee ?? null,
      expectedCost: data?.expectedCost ?? null,
      toxicity: data?.toxicity ?? null,
      recommendedSplitCount: data?.recommendedSplitCount ?? null,
      poolMidPrice: data?.clearance?.poolMidPrice ?? null,
      payerAccountId: parity.payerAccountId ?? null,
      executeWith,
      claimWith,
      warnings,
      payment,
    };
    return { raw, humanMessage: describeClearance(params, data, { clearanceId, maxBps, validUntilMs, executeWith, warnings, paymentText: paymentLine(payment), payer: parity.payerAccountId }) };
  }
}

function operatorOf(client: Client | undefined): string | undefined {
  try {
    return client?.operatorAccountId?.toString();
  } catch {
    return undefined;
  }
}

function describeClearance(
  params: CheckSwapSafetyParams,
  data: ProtectedExecuteResponse,
  extra: {
    clearanceId: string | undefined;
    maxBps: number;
    validUntilMs: number | undefined;
    executeWith: { tool: string; params: Record<string, unknown> } | null;
    warnings: string[];
    paymentText: string;
    payer: string | undefined;
  }
): string {
  const unit = params.side === "SELL_HBAR" ? "HBAR" : "USDC";
  const trade = `${params.side} ${params.amountIn} ${unit} on HBAR-USDC (max ${params.maxSlippageBps} bps)`;
  const lines: string[] = [];
  const reasons = data?.reasons?.length ? data.reasons.join("; ") : "none given";
  const cost = data?.expectedCost;
  const tox = data?.toxicity;

  if (data?.cleared) {
    lines.push(`CLEARED: Parity cleared ${trade}. Clearance id: ${extra.clearanceId ?? "unknown"}.`);
    lines.push(
      `Guarantee: if ${extra.payer ?? "the paying account"} executes this swap before ${fmtTime(extra.validUntilMs)} and realized slippage vs the pool mid${
        data.clearance?.poolMidPrice ? ` (${data.clearance.poolMidPrice} USDC/HBAR)` : ""
      } exceeds ${extra.maxBps} bps, the fee is refunded on-chain.`
    );
  } else {
    lines.push(`NOT CLEARED: do not execute ${trade} as specified.`);
  }
  lines.push(`Reasons: ${reasons}.`);
  if (cost) {
    lines.push(
      `Expected all-in cost ${cost.allInCostBps} bps (LP fee ${cost.feeBps} + impact ${cost.priceImpactBps})${
        cost.withinSingleRange === false ? ", crosses liquidity ranges" : ""
      }.`
    );
  }
  if (tox) lines.push(`Toxicity ${tox.score}/100 (${tox.regime}).`);
  if (data?.recommendedSplitCount && data.recommendedSplitCount > 1) {
    lines.push(`Recommended: split into ${data.recommendedSplitCount} swaps.`);
  }
  if (extra.executeWith && extra.clearanceId) {
    lines.push(
      `Next: call ${extra.executeWith.tool} with ${JSON.stringify(extra.executeWith.params)}, wait ~6 s, then call ${PARITY_CLAIM_GUARANTEE_TOOL} with clearanceId "${extra.clearanceId}" and the swap's transaction id.`
    );
  }
  for (const w of extra.warnings) lines.push(`Warning: ${w}`);
  lines.push(extra.paymentText);
  return lines.join("\n");
}
