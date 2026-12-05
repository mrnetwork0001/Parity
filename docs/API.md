# Parity Gateway API

Base URL: `X402_GATEWAY_URL` (default `http://localhost:4020`). All types referenced below are exported from
[`@parity/quant-kernel`](../packages/quant-kernel/src/types.ts).

Network default is **Hedera mainnet** (`hedera:mainnet`, USDC `0.0.456858`). Testnet is selectable via env.

## Free endpoints

| Method | Path | Returns |
|---|---|---|
| GET | `/health` | `{ ok, service, network, operatorAccountId, facilitatorUrl, hcsPublisherEnabled, agentOnline, agentHeartbeatMs }` |
| GET | `/ucp.json`, `/.well-known/ucp` | UCP agent card: prices, topics, guarantee policy, track record (see below) |
| GET | `/agent.json`, `/.well-known/agent-registration.json` | ERC-8004 registration file (identity and service endpoints only) |
| GET | `/status` | `StatusResponse` (see below) — what the dashboard polls |
| GET | `/track-record` | `{ summary: TrackRecordSummary, predictions: Prediction[], scores: PredictionScore[], topicId, verifyHint }` |
| GET | `/verify/decision/:hash` | `{ decisionProofHash, algorithm, proofPayload, hcsAnchor, recomputedHash, matches, verifyUrl, trackRecord }`; without `:hash`, the latest decision |
| GET | `/guarantees` | `{ clearances: Clearance[], stats: GuaranteeStats }` |
| GET | `/guarantees/:id` | `Clearance` or 404 |
| POST | `/guarantee/claim` | body `{ clearanceId: string, transactionId: string }` → `GuaranteeClaimResult` (+ `refundTx` when refunded) |

```ts
interface GuaranteeStats { issued: number; cleared: number; claimed: number; honored: number; refunded: number; refundedUsd: number; feesUsd: number; }

interface StatusResponse {
  network: string;                 // "hedera:mainnet" | "hedera:testnet"
  operatorAccountId: string;
  hashscanBase: string;            // e.g. "https://hashscan.io/mainnet"
  mirrorNodeUrl: string;
  topics: { decision: string | null; pnl: string | null; track: string | null };
  agentOnline: boolean;            // agent pushed a snapshot in the last 3 poll intervals
  agentHeartbeatMs: number | null;
  snapshot: MarketSnapshot;        // includes provenance: Record<string,string>
  mandate: EnsMandate;
  ensSource: string;               // "live" | "cached" | "unavailable" | "local-fallback" | "bootstrap"
  ensProfile: unknown | null;      // ENSIP-25/26/28/31 profile from @parity/ens, shape may evolve
  latestDecision: RiskDecision;
  economics: UnitEconomicsSnapshot;
  pricing: EndpointPricing;        // live x402 prices
  treasury: TreasuryState | null;
  trackRecord: TrackRecordSummary;
  guarantees: GuaranteeStats;
  predictions: Prediction[];       // last 50
  scores: PredictionScore[];       // last 50
  clearances: Clearance[];         // last 50
  executions: ExecutionRecord[];   // last 50
  ledger: LedgerEntry[];           // last 100
  hook: { status: string; reason: string; txHash?: string; explorerUrl?: string; chainId?: number; score?: number } | null;
  bootstrap: boolean;              // true until the agent has pushed real data — UI must label numbers as placeholders
}
```

## Paid endpoints (x402 v2, `exact` scheme, one USD price on three rails)

Prices are dynamic: `pricing.pricesUsd[...]` = base × margin × risk(regime) × survival × credibility.

| Rail | Network | Asset | Routes |
|---|---|---|---|
| USDC on Hedera | `hedera:mainnet` | `0.0.456858` | all three |
| Native HBAR | `hedera:mainnet` | `0.0.0` (8 decimals), the USD price converted at the pool mid, rounded up to the tinybar | toxicity-quote, rebalance-plan |
| USDC on Base | `eip155:8453` | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | toxicity-quote, rebalance-plan |

Blocky402 settles the Hedera rails and pays the network fee; PayAI settles Base. `protected-execute` is USDC on Hedera only, because its refund is paid there.

**Paying in HBAR from a stock x402 client.** `@x402/core` only allows the default asset (Hedera USDC) unless told otherwise, so a client that wants the HBAR rail must allow-list `0.0.0`, or it fails locally with "All payment requirements were rejected by spendControls":

```ts
const client = new x402Client()
  .setSpendControls({ allowedAssets: [{ network: "hedera:mainnet", asset: "0.0.0", maxAmountPerPayment: "200000000" }] }) // cap: 2 HBAR
  .register("hedera:mainnet", new ExactHederaScheme(signer));
```

**Retries and repeat buys.**
- Send an `Idempotency-Key` header (16 to 128 characters of `A-Z a-z 0-9 _ -`), or the x402 `payment-identifier` extension. The same key on the same request replays the stored paid reply with `x-parity-idempotent-replay: true` and settles nothing. The same key on a different request gets 422; one still in flight gets 409. Replies are kept for 24 hours.
- A quote changes only when the desk rescores (about every 60 s). The free 402 and every paid reply carry `x-parity-quote-id` and `x-parity-quote-valid-until`. A call without an `Idempotency-Key` is a new purchase and is charged, even for the same quote id, so compare the 402's quote id with the one you hold before paying.
- `x-parity-clearance-id` is set only on `protected-execute` replies.

| Method | Path | Price key | Body / query | Response |
|---|---|---|---|---|
| GET | `/x402/toxicity-quote?pair=HBAR-USDC` | `toxicity-quote` | – | `{ quoteId, provider, quote: ToxicityQuote, freshness, provenance, trackRecord, pricing, decisionProofHash, verification }` |
| POST | `/x402/rebalance-plan` | `rebalance-plan` | `{ positionNotionalUsd?, positionDeltaRatio?, currentTick?, currentTickLower?, currentTickUpper? }` | `{ provider, quote, plan: RebalancePlan }` |
| POST | `/x402/protected-execute` | `protected-execute` | `{ side: "SELL_HBAR" \| "BUY_HBAR", amountIn: number, maxSlippageBps: number, pair?: "HBAR-USDC", callerAgentId?: string }` | `ProtectedExecuteResponse` |

```ts
interface ProtectedExecuteResponse {
  cleared: boolean;
  reasons: string[];               // why (not) cleared
  clearance: Clearance;            // payer/paymentTx are bound after settlement; fetch /guarantees/:id
  expectedCost: ImpactEstimate;    // LP fee + price impact on the execution pool
  toxicity: { score: number; regime: VolatilityRegime };
  recommendedSplitCount: number;
  guarantee: { maxSlippageBps: number; validUntilMs: number; claimUrl: "/guarantee/claim"; policy: string };
}
```

The response header `x-parity-clearance-id` carries the clearance id.

### Slippage guarantee

If a cleared trade, executed by the **same Hedera account that paid for the clearance** within its validity window,
realizes more slippage versus the pool mid at clearance time than `guarantee.maxSlippageBps`, then
`POST /guarantee/claim` verifies the swap from the Hedera Mirror Node and refunds the clearance fee on-chain (USDC).
Each clearance can be claimed once.

## Agent card (`/ucp.json`, `/.well-known/ucp`)

```jsonc
{
  "schema": "ucp.agent-card.v1",
  "name": "Parity",
  "description": "...",
  "identity": { "ensName", "erc8004Registry", "erc8004AgentId", "hederaAccountId", "network" },
  "auditTopics": { "decisionsTopicId", "pnlTopicId", "trackTopicId" },
  "x402": { "facilitatorUrl", "network", "asset", "endpoints": [{ "method", "path", "priceUsd", "description" }] },
  "guarantee": { "policy", "claimUrl" },
  "trackRecord": TrackRecordSummary,
  "plugin": { "package": "@parity/hedera-agent-kit-plugin", "tools": ["parity_check_swap_safety", "parity_get_toxicity_quote", "parity_claim_guarantee"] }
}
```

## HCS message schemas (all JSON, one message each, < 1 KB)

| Schema | Topic | Emitted by |
|---|---|---|
| `parity.decision.v1` | decision | agent, every cycle: `{ poolId, finalAction, approved, proposalSource, toxicityScore, regime, expectedNetEvUsd, decisionProofHash, ts }` |
| `parity.execution.v1` | decision | agent, after a live swap: `ExecutionRecord` subset |
| `parity.prediction.v1` | track | agent: `Prediction` |
| `parity.score.v1` | track | agent: `PredictionScore` |
| `parity.pnl.v1` | pnl | agent + gateway: `LedgerEntry` |
| `parity.clearance.v1` | pnl | gateway: compact `Clearance` |
| `parity.refund.v1` | pnl | gateway: `{ clearanceId, payer, realizedSlippageBps, guaranteedMaxSlippageBps, refundTx, refundAmountUsd }` |
| `parity.agent-card.v1` | decision | agent on start-up: compact agent card |

Mirror Node: `GET {mirror}/api/v1/topics/{topicId}/messages?order=desc&limit=100` → `messages[].message` is base64 JSON.
