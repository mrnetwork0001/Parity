export type ParityErrorCode =
  | "HTTP_ERROR"
  | "PAYER_REQUIRED"
  | "SPEND_CAP_EXCEEDED"
  | "UNSUPPORTED_PAYMENT"
  | "PAYMENT_FAILED"
  | "INVALID_RESPONSE";

/** Base error for everything the Parity client throws. `code` is stable and safe to branch on. */
export class ParityError extends Error {
  readonly code: ParityErrorCode;
  readonly status?: number;
  readonly details?: unknown;

  constructor(code: ParityErrorCode, message: string, options: { status?: number; details?: unknown; cause?: unknown } = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "ParityError";
    this.code = code;
    this.status = options.status;
    this.details = options.details;
  }
}

/** Thrown before any payment is signed when the 402 challenge price exceeds `maxPaymentUsd`. */
export class ParitySpendCapError extends ParityError {
  readonly priceUsd: number | null;
  readonly maxPaymentUsd: number;
  readonly path: string;

  constructor(path: string, priceUsd: number | null, maxPaymentUsd: number, cause?: unknown) {
    super(
      "SPEND_CAP_EXCEEDED",
      priceUsd === null
        ? `Refused to pay for ${path}: the price could not be read from the x402 challenge, so it cannot be checked against the $${maxPaymentUsd} cap.`
        : `Refused to pay for ${path}: price $${priceUsd} exceeds the spend cap of $${maxPaymentUsd} per call. Nothing was paid.`,
      { details: { path, priceUsd, maxPaymentUsd }, cause }
    );
    this.name = "ParitySpendCapError";
    this.priceUsd = priceUsd;
    this.maxPaymentUsd = maxPaymentUsd;
    this.path = path;
  }
}
