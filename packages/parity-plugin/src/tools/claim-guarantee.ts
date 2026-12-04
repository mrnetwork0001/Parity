import { TOOL_TYPE, type Context } from "@hashgraph/hedera-agent-kit";
import { z } from "zod";
import { fmtUsd, ParityBaseTool, type ParityToolDeps, type ParityToolResult } from "./base.js";
import { PARITY_CHECK_SWAP_SAFETY_TOOL, PARITY_CLAIM_GUARANTEE_TOOL } from "./names.js";

/** `0.0.1234@1712345678.123456789` (SDK) or `0.0.1234-1712345678-123456789` (mirror node). */
export const HEDERA_TRANSACTION_ID_REGEX = /^\d+\.\d+\.\d+(@\d+\.\d+|-\d+-\d+)$/;

export const claimGuaranteeParameters = () =>
  z.object({
    clearanceId: z.string().trim().min(1).max(200).describe(`The clearanceId returned by ${PARITY_CHECK_SWAP_SAFETY_TOOL}.`),
    transactionId: z
      .string()
      .trim()
      .regex(HEDERA_TRANSACTION_ID_REGEX, 'Expected a Hedera transaction id like "0.0.1234@1712345678.123456789"')
      .describe('Hedera transaction id of the executed swap, e.g. "0.0.1234@1712345678.123456789".'),
  });
export type ClaimGuaranteeParams = z.infer<ReturnType<typeof claimGuaranteeParameters>>;

export const claimGuaranteeDescription = (_deps: ParityToolDeps) => `
FREE (no payment). Claims Parity's slippage guarantee for a swap you executed after
${PARITY_CHECK_SWAP_SAFETY_TOOL} cleared it. Always call this after executing a cleared swap.

Parity reads the swap from the Hedera Mirror Node and returns one of:
- REFUNDED: realized slippage exceeded the guarantee, so the clearance fee was refunded on-chain in USDC
  (the refund transaction id is included).
- HONORED: slippage stayed within the guarantee. Nothing is owed, and the trade went as promised.
- REJECTED: the claim is invalid. Typical reasons: the swap was signed by a different account than the
  one that paid, it ran outside the validity window, the trade was not cleared, the clearance was already
  claimed, or the transaction is not on the Mirror Node yet.

Wait about 6 seconds after the swap before claiming so the Mirror Node has the record.
Each clearance can be claimed once.

Parameters:
- clearanceId (str, required): from ${PARITY_CHECK_SWAP_SAFETY_TOOL}.
- transactionId (str, required): the swap's Hedera transaction id, e.g. "0.0.1234@1712345678.123456789",
  exactly as the swap tool returned it.
`;

export class ClaimParityGuaranteeTool extends ParityBaseTool<ClaimGuaranteeParams, ClaimGuaranteeParams> {
  method = PARITY_CLAIM_GUARANTEE_TOOL;
  name = "Claim Parity Slippage Guarantee";
  description: string;
  parameters = claimGuaranteeParameters();
  // An HTTP call that may make Parity send a refund; it never spends this agent's funds.
  override toolType = TOOL_TYPE.OTHER;

  constructor(deps: ParityToolDeps, _context: Context = {}) {
    super(deps);
    this.description = claimGuaranteeDescription(deps);
  }

  async normalizeParams(params: ClaimGuaranteeParams): Promise<ClaimGuaranteeParams> {
    return claimGuaranteeParameters().parse(params ?? {});
  }

  async coreAction(params: ClaimGuaranteeParams): Promise<ParityToolResult> {
    const result = await this.deps.parity.claimGuarantee(params);
    const slip =
      result.realizedSlippageBps !== undefined
        ? ` Realized slippage ${result.realizedSlippageBps} bps vs guaranteed ${result.guaranteedMaxSlippageBps ?? "?"} bps.`
        : "";
    let humanMessage: string;
    switch (result.status) {
      case "REFUNDED":
        humanMessage = `REFUNDED: Parity's guarantee was breached and the fee (${fmtUsd(result.refundAmountUsd)}) was refunded on-chain${
          result.refundTx ? ` in transaction ${result.refundTx}` : ""
        }.${slip} Reason: ${result.reason}`;
        break;
      case "HONORED":
        humanMessage = `HONORED: the swap stayed within Parity's guarantee, so no refund is due.${slip} Reason: ${result.reason}`;
        break;
      case "REJECTED":
        humanMessage = `REJECTED: the claim was not accepted. Reason: ${result.reason}`;
        break;
      default:
        humanMessage = `Parity answered the claim with status ${String((result as { status?: unknown }).status)}: ${result.reason ?? "no reason given"}`;
    }
    return { raw: { claim: result, clearanceId: params.clearanceId, transactionId: params.transactionId }, humanMessage };
  }
}
