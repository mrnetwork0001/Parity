import type { Metadata } from "next";
import { A, C, Callout, DocArticle, H2, H3, P, Pre, Table } from "@/components/docs/prose";
import { GATEWAY_URL, MAINNET, PRICING, examplePrice } from "@/components/docs/facts";

export const metadata: Metadata = { title: "HTTP API" };

const W = PRICING.weights;

export default function Api() {
  return (
    <DocArticle
      href="/docs/api"
      title={
        <>
          The gateway, route by <em>route</em>
        </>
      }
      lead={
        <>
          <strong>
            The x402 gateway (<C>apps/x402-gateway/src/app.ts</C>, Hono) serves ten free routes, three paid x402 routes
            and one internal route the agent pushes to.
          </strong>{" "}
          The base URL is <C>X402_GATEWAY_URL</C> (default <C>http://localhost:4020</C>); this build points at{" "}
          <C>{GATEWAY_URL}</C>. Types come from <C>packages/quant-kernel/src/types.ts</C>. CORS is open to every origin.
        </>
      }
    >
      <H2 id="routes">Every route</H2>
      <Table
        head={["Method", "Path", "Price", "Purpose"]}
        minWidth={42}
        rows={[
          ["GET", <C key="1">/health</C>, "Free", "Liveness, network, operator, facilitator, whether HCS publishing is on, agent heartbeat"],
          ["GET", <C key="2">/status</C>, "Free", "Everything the dashboard shows (below)"],
          ["GET", <C key="3">/agent.json</C>, "Free", "ERC-8004 registration file"],
          ["GET", <C key="4">/.well-known/agent-registration.json</C>, "Free", "Same as /agent.json"],
          ["GET", <C key="5">/.well-known/ucp</C>, "Free", "UCP agent card: identity, audit topics, live prices, guarantee policy"],
          ["GET", <C key="6">/ucp.json</C>, "Free", "Same as /.well-known/ucp"],
          ["GET", <C key="15">/verify/decision/:hash</C>, "Free", "A decision proof: the hashed payload, its recomputed hash and its HCS anchor (or the latest, without :hash)"],
          ["GET", <C key="7">/track-record</C>, "Free", "Track-record summary, the last 500 predictions and scores, topic id, Mirror Node hint"],
          ["GET", <C key="8">/guarantees</C>, "Free", "The last 200 clearances and guarantee stats"],
          ["GET", <C key="9">/guarantees/:id</C>, "Free", "One clearance, or 404"],
          ["POST", <C key="10">/guarantee/claim</C>, "Free", "Claim the slippage guarantee for a cleared swap"],
          ["GET", <C key="11">/x402/toxicity-quote</C>, `x402, ${W["toxicity-quote"]}× (${examplePrice(W["toxicity-quote"])})`, "Live toxicity quote"],
          ["POST", <C key="12">/x402/rebalance-plan</C>, `x402, ${W["rebalance-plan"]}× (${examplePrice(W["rebalance-plan"])})`, "EV-optimal range and hedge plan for your position"],
          ["POST", <C key="13">/x402/protected-execute</C>, `x402, ${W["protected-execute"]}× (${examplePrice(W["protected-execute"])})`, "Pre-trade clearance with a slippage guarantee"],
          ["POST", <C key="14">/internal/snapshot</C>, "Internal", <>Agent push; needs <C>x-parity-secret</C> when <C>INTERNAL_SYNC_SECRET</C> is set, loopback only when it is not</>],
        ]}
      />
      <P>
        Paid prices are the calm-market defaults; see <A href="/docs/x402">x402 endpoints and pricing</A> for the formula.
        Paid routes use x402 v2, scheme <C>exact</C>, on <C>hedera:mainnet</C> in USDC <C>{MAINNET.x402UsdcTokenId}</C> or native HBAR (<C>0.0.0</C>, the same USD price at the pool mid), and on Base (<C>eip155:8453</C>) in USDC. Protected-execute is USDC on Hedera only. Every paid route accepts an <C>Idempotency-Key</C> (or the x402 payment-identifier): the same key replays the stored reply, a different request with that key gets 422, and one still in flight gets 409. The free 402 on toxicity-quote carries <C>x-parity-quote-id</C> and <C>x-parity-quote-valid-until</C>.
      </P>

      <H2 id="free">Free routes</H2>
      <H3 id="health">GET /health</H3>
      <Pre title="response" lang="json">{`
{
  "ok": true,
  "service": "parity-x402-gateway",
  "network": "hedera:mainnet",
  "operatorAccountId": "0.0.x",
  "facilitatorUrl": "https://api.blocky402.com",
  "hcsPublisherEnabled": true,
  "agentOnline": true,
  "agentHeartbeatMs": 1764849600000
}`}</Pre>

      <H3 id="status">GET /status</H3>
      <Pre title="StatusResponse" lang="ts">{`
{
  network: string;                 // "hedera:mainnet" | "hedera:testnet"
  operatorAccountId: string;
  hashscanBase: string;            // "https://hashscan.io/mainnet"
  mirrorNodeUrl: string;
  topics: { decision: string | null; pnl: string | null; track: string | null };
  agentOnline: boolean;            // last push younger than 3 poll intervals + 30 s
  agentHeartbeatMs: number | null;
  bootstrap: boolean;              // true until the agent's first push: numbers are placeholders
  snapshot: MarketSnapshot;        // includes provenance
  mandate: EnsMandate;
  ensSource: string;               // "mainnet-live" | "sepolia-live" | "cached" | "unavailable" | "local-fallback" | "bootstrap"
  ensProfile: unknown | null;      // ENSIP-25/26/28/31 profile
  latestDecision: RiskDecision;
  economics: UnitEconomicsSnapshot;
  pricing: EndpointPricing;
  treasury: TreasuryState | null;
  trackRecord: TrackRecordSummary;
  guarantees: GuaranteeStats;      // issued, cleared, claimed, honored, refunded, refundedUsd, feesUsd
  predictions: Prediction[];       // last 50
  scores: PredictionScore[];       // last 50
  clearances: Clearance[];         // last 50
  executions: ExecutionRecord[];   // last 50
  ledger: LedgerEntry[];           // last 100
  hook: { status; reason; txHash?; explorerUrl?; chainId?; score? } | null;
}`}</Pre>

      <H3 id="track-record">GET /track-record</H3>
      <Pre title="response" lang="ts">{`
{
  summary: TrackRecordSummary;
  predictions: Prediction[];       // last 500
  scores: PredictionScore[];       // last 500
  topicId: string | null;
  verifyHint: string | null;       // "{mirror}/api/v1/topics/{topicId}/messages?order=desc&limit=100"
}`}</Pre>

      <H3 id="guarantees">GET /guarantees and /guarantees/:id</H3>
      <P>
        <C>/guarantees</C> returns <C>{`{ clearances: Clearance[], stats: GuaranteeStats }`}</C> with the last 200
        clearances. <C>/guarantees/:id</C> returns one <C>Clearance</C> or <C>404 {`{ "error": "Unknown clearance" }`}</C>.
      </P>

      <H3 id="claim">POST /guarantee/claim</H3>
      <Pre title="request" lang="bash">{`
curl -s -X POST ${GATEWAY_URL}/guarantee/claim \\
  -H 'content-type: application/json' \\
  -d '{ "clearanceId": "clr_…", "transactionId": "0.0.1234@1764849600.123456789" }'`}</Pre>
      <Pre title="response (GuaranteeClaimResult)" lang="json">{`
{
  "status": "REFUNDED",
  "reason": "Realized 92.4 bps > guaranteed 80 bps: fee refunded",
  "transactionId": "0.0.1234@1764849600.123456789",
  "fill": { "side": "SELL_HBAR", "hbarAmount": 10, "usdcAmount": 1.71, "executionPrice": 0.171 },
  "realizedSlippageBps": 92.4,
  "guaranteedMaxSlippageBps": 80,
  "refundAmountUsd": 0.025,
  "refundTx": "0.0.x@1764849607.000000000",
  "evaluatedAtMs": 1764849608000
}`}</Pre>
      <P>
        The numbers in this example are illustrative. <C>clearanceId</C> is 1 to 64 characters; <C>transactionId</C>{" "}
        must look like <C>0.0.x@secs.nanos</C> or <C>0.0.x-secs-nanos</C>.
      </P>

      <H2 id="paid">Paid routes</H2>
      <P>
        Before the agent&apos;s first push every paid route answers <C>503</C> &quot;Risk agent warming up; you were not
        charged.&quot; Without a payment, each answers <C>402</C> with the challenge in the <C>payment-required</C>{" "}
        header.
      </P>

      <H3 id="toxicity-quote">GET /x402/toxicity-quote?pair=HBAR-USDC</H3>
      <Pre title="response" lang="ts">{`
{
  quoteId: string;                 // also in the x-parity-quote-id header; stable for one snapshot
  provider: string;                // the ENS name
  hederaAccountId: string;
  quote: ToxicityQuote;            // ewmaAnnualizedVolPct, crossVenueSkewBps, toxicityScore, regime,
                                   // recommendedDynamicFeeBps, recommendedTickHalfWidth, maxSafeSlippageBps,
                                   // recommendedSplitCount, estimated24hLvrUsd
  freshness: {
    scoredAtMs: number;            // when the desk scored the snapshot (= quote.timestampMs)
    servedAtMs: number;
    ageMs: number;
    validUntilMs: number;          // the gateway stops selling the snapshot after this
    maxAgeMs: number;
    rescoreIntervalMs: number;
    liveVenueCheck: { venuePrice: number; driftBps: number; checkedAtMs: number } | null;
  };
  referencePrice: number;
  venuePrice: number;
  provenance: Record<string, string>;  // venuePrice, referencePrice, volatility, orderFlow, feeApr
  trackRecord: TrackRecordSummary;
  pricing: EndpointPricing;
  decisionProofHash: string;
  verification: {
    algorithm: string;             // sha256(proofPayload as UTF-8), hex
    proofPayload: string | null;   // the exact JSON that was hashed
    hcsAnchor: { topicId, sequenceNumber, transactionId, consensusTimestamp,
                 mirrorMessageUrl, hashscanUrl } | null;
    verifyUrl: string;             // GET /verify/decision/:hash
    trackRecord: { topicId, url, mirrorUrl };
  };
}`}</Pre>
      <P>
        The handler always quotes the desk&apos;s HBAR-USDC snapshot; the <C>pair</C> query is not read. A snapshot older
        than <C>maxAgeMs</C> is not sold: the route answers <C>503</C> and nothing settles. To check a proof, recompute
        sha256 over <C>proofPayload</C>, then read the HCS message at <C>hcsAnchor.mirrorMessageUrl</C> and compare its{" "}
        <C>decisionProofHash</C>. The <C>payment-required</C> challenge names the asset in <C>extra</C> (
        <C>{`{ symbol: "USDC", decimals: 6 }`}</C>) next to the facilitator&apos;s <C>feePayer</C>.
      </P>

      <H3 id="rebalance-plan">POST /x402/rebalance-plan</H3>
      <Pre title="request (every field optional)" lang="jsonc">{`
{
  "positionNotionalUsd": 2500,       // > 0, at most 10,000,000
  "positionDeltaRatio": 0.2,         // -1 to 1; (HBAR USD - USDC) / total
  "currentTick": -170000,
  "currentTickLower": -170480,
  "currentTickUpper": -169520
}`}</Pre>
      <P>
        Your fields override the desk&apos;s snapshot, and the response is{" "}
        <C>{`{ provider, quote: ToxicityQuote, plan: RebalancePlan }`}</C>. <C>plan</C> holds the recommended action,
        tick range, hedge size, projected fees, friction, LVR, expected net EV, <C>lpEdgeDailyPct</C>, all seven range
        candidates and a rationale.
      </P>

      <H3 id="protected-execute">POST /x402/protected-execute</H3>
      <Pre title="request" lang="jsonc">{`
{
  "side": "SELL_HBAR",               // or "BUY_HBAR"
  "amountIn": 10,                    // display units of the input token, > 0
  "maxSlippageBps": 80,              // all-in, > 0 and at most 2000
  "pair": "HBAR-USDC",               // optional, the only value
  "callerAgentId": "my-agent"        // optional, up to 200 characters
}`}</Pre>
      <Pre title="response (ProtectedExecuteResponse)" lang="ts">{`
{
  cleared: boolean;
  reasons: string[];               // why (not) cleared
  clearance: Clearance;            // payer and paymentTx are bound after settlement: fetch /guarantees/:id
  expectedCost: ImpactEstimate;    // side, amountIn, feeBps, priceImpactBps, allInCostBps, withinSingleRange
  toxicity: { score: number; regime: "CALM" | "ELEVATED" | "TOXIC" };
  recommendedSplitCount: number;
  guarantee: { maxSlippageBps: number; validUntilMs: number; claimUrl: "/guarantee/claim"; policy: string };
}`}</Pre>
      <P>
        The response header <C>x-parity-clearance-id</C> carries the clearance id. Rules and claim flow are on{" "}
        <A href="/docs/guarantee">Slippage guarantee</A>.
      </P>

      <H2 id="errors">Status codes</H2>
      <Table
        head={["Code", "Route", "Meaning"]}
        minWidth={34}
        rows={[
          ["400", "rebalance-plan, protected-execute, claim", "The body failed validation; the error tree explains why"],
          ["401", "/internal/snapshot", "Missing or wrong x-parity-secret"],
          ["402", "/x402/*", "Payment required; read the payment-required header"],
          ["404", "/guarantees/:id, claim", "Unknown clearance"],
          ["409", "claim", "The clearance payment has not settled, or a claim is already in progress"],
          ["422", "claim", "The claim was REJECTED; the clearance stays open"],
          ["502", "claim", "A refund is owed but the transfer failed"],
          ["503", "/x402/*", "Agent warming up, or the execution pool is unavailable; you are not charged"],
        ]}
      />

      <H2 id="hcs">HCS message schemas</H2>
      <P>All messages are single JSON documents on the topics from <C>pnpm init:topics</C>.</P>
      <Table
        head={["Schema", "Topic", "Sent by", "Carries"]}
        minWidth={44}
        rows={[
          [<C key="a">parity.decision.v1</C>, "decision", "agent, every cycle", "poolId, finalAction, approved, proposalSource, toxicityScore, regime, venuePx, refPx, expectedNetEvUsd, lpEdgeDailyPct, failed checks, decisionProofHash, ts"],
          [<C key="b">parity.execution.v1</C>, "decision", "agent, after a live swap", "action, side, amountIn, quotedOut, costBps, tx, proof"],
          [<C key="c">parity.mode.v1</C>, "decision", "agent, on a mode change", "from, to, reason, runwayDays, ts"],
          [<C key="d">parity.agent-card.v1</C>, "decision", "agent, on start-up", "name, account, ens, erc8004, gateway, topics, ts"],
          [<C key="e">parity.prediction.v1</C>, "track", "agent", "Prediction"],
          [<C key="f">parity.score.v1</C>, "track", "agent", "PredictionScore"],
          [<C key="g">parity.pnl.v1</C>, "pnl", "agent and gateway", "LedgerEntry"],
          [<C key="h">parity.clearance.v1</C>, "pnl", "gateway, after a clearance is paid", "id, payer, cleared, mid, guaranteedBps, notionalUsd, feeUsd, paymentTx, expiresAtMs, proof"],
          [<C key="i">parity.refund.v1</C>, "pnl", "gateway, after a claim", "clearanceId, payer, status, swapTx, realizedSlippageBps, guaranteedMaxSlippageBps, refundTx, refundAmountUsd"],
        ]}
      />
      <Pre title="read a topic from the Mirror Node" lang="bash">{`
curl -s "${MAINNET.mirrorNodeUrl}/api/v1/topics/<topicId>/messages?order=desc&limit=100" \\
  | jq -r '.messages[].message | @base64d'`}</Pre>

      <Callout kind="caveat" title="Lock down /internal/snapshot">
        A push replaces the snapshot, mandate and decision the gateway sells. With <C>INTERNAL_SYNC_SECRET</C> unset the
        gateway accepts pushes from loopback only (403 otherwise) and warns at startup; set the secret on both the agent
        and the gateway whenever they run on different hosts.
      </Callout>
    </DocArticle>
  );
}
