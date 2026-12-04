import { BaseTool, TOOL_STATUS, untypedQueryOutputParser, type Context } from "@hashgraph/hedera-agent-kit";
import type { Client } from "@hiero-ledger/sdk";
import { ParityError } from "../errors.js";
import type { ParityClient } from "../client.js";

export interface ParityToolResult {
  raw: Record<string, unknown>;
  humanMessage: string;
}

export interface ParityToolDeps {
  parity: ParityClient;
  /** Default `callerAgentId` sent to Parity when the LLM does not supply one. */
  callerAgentId?: string;
}

const ERROR_GUIDANCE: Partial<Record<ParityError["code"], string>> = {
  SPEND_CAP_EXCEEDED:
    "Nothing was paid. Do not retry this call; tell the operator the price and that raising maxPaymentUsd in createParityPlugin would allow it.",
  PAYER_REQUIRED:
    "Nothing was paid. Paid Parity tools need a payer: pass payer { accountId, privateKey } to createParityPlugin.",
  UNSUPPORTED_PAYMENT:
    "Nothing was paid. The gateway asked for a payment this agent is not configured to make (wrong network or a non-USDC asset).",
  PAYMENT_FAILED:
    "The payment did not go through. Check that the payer holds USDC on the configured Hedera network and is associated with the USDC token.",
};

/**
 * Shared Hedera Agent Kit v4 plumbing for Parity tools: off-chain HTTP calls, so the pipeline is
 * `normalizeParams` (zod parse) -> `coreAction` (call Parity) and no `secondaryAction`.
 * Context hooks and policies still run because `execute()` is inherited from `BaseTool`.
 */
export abstract class ParityBaseTool<TParams, TNormalised> extends BaseTool<TParams, TNormalised> {
  override outputParser = untypedQueryOutputParser;
  protected readonly deps: ParityToolDeps;

  constructor(deps: ParityToolDeps) {
    super();
    this.deps = deps;
  }

  abstract override coreAction(normalisedParams: TNormalised, context: Context, client: Client): Promise<ParityToolResult>;

  override async shouldSecondaryAction(_coreActionResult: unknown, _context: Context): Promise<boolean> {
    return false;
  }

  override async secondaryAction(_request: unknown, _client: Client, _context: Context): Promise<null> {
    return null;
  }

  override async handleError(error: unknown, _context: Context): Promise<ParityToolResult> {
    const base = `Failed to execute ${this.method}`;
    const detail = isZodError(error)
      ? `invalid parameters: ${(error as { issues: Array<{ path: PropertyKey[]; message: string }> }).issues
          .map((i) => `${i.path.map(String).join(".") || "params"}: ${i.message}`)
          .join("; ")}`
      : error instanceof Error
        ? error.message
        : String(error);
    const raw: Record<string, unknown> = { status: TOOL_STATUS.ERROR, error: `${base}: ${detail}` };
    let guidance = "";
    if (error instanceof ParityError) {
      raw.code = error.code;
      if (error.status !== undefined) raw.httpStatus = error.status;
      if (error.details !== undefined) raw.details = error.details;
      guidance = ERROR_GUIDANCE[error.code] ?? "";
    } else if (isZodError(error)) {
      raw.code = "INVALID_PARAMS";
      guidance = "Fix the parameters and call the tool again.";
    }
    return { raw, humanMessage: guidance ? `${base}: ${detail}\n${guidance}` : `${base}: ${detail}` };
  }
}

function isZodError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: string }).name === "ZodError" &&
    Array.isArray((error as { issues?: unknown }).issues)
  );
}

export function fmtUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "unknown";
  return `$${value < 0.01 ? value.toFixed(6).replace(/0+$/, "").replace(/\.$/, "") : value.toFixed(4)}`;
}

export function fmtTime(ms: number | null | undefined): string {
  return typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).toISOString() : "unknown";
}

export function paymentLine(payment: { priceUsd: number | null; transaction?: string; settled: boolean }): string {
  if (!payment.settled) return "No payment was required.";
  return `Paid ${fmtUsd(payment.priceUsd)} USDC via x402${payment.transaction ? ` (settlement tx ${payment.transaction})` : ""}.`;
}
