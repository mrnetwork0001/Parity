import type { Metadata } from "next";
import { A, C, Callout, Checks, DocArticle, H2, P, Pre, Table, UL } from "@/components/docs/prose";

export const metadata: Metadata = { title: "Risk kernel" };

export default function RiskKernel() {
  return (
    <DocArticle
      href="/docs/risk-kernel"
      title={
        <>
          The kernel has the <em>last</em> word
        </>
      }
      lead={
        <>
          <strong>
            The risk kernel, <C>evaluateDecision</C> in <C>packages/quant-kernel/src/riskKernel.ts</C>, is pure
            deterministic code that rules on every proposal: eight checks, a final action and a SHA-256 proof.
          </strong>{" "}
          An LLM can suggest a trade. It cannot make the desk trade against the quant model, outside the ENS mandate, or
          while the treasury forbids it.
        </>
      }
    >
      <H2 id="checks">The eight checks</H2>
      <P>
        The kernel recomputes the toxicity quote and the range plan from the snapshot itself, then evaluates every check
        on every cycle. Trading actions are <C>REBALANCE_RANGE</C> and <C>DELTA_HEDGE</C>; the last three checks always
        pass for <C>HOLD</C>.
      </P>
      <Checks
        label="evaluateDecision · riskKernel.ts"
        meta="8 checks"
        items={[
          {
            name: "ENS_MANDATE_ACTIVE",
            rule: "The ENS mandate is active and not revoked. This is the kill-switch.",
            limit: "parity.paused / revoked",
          },
          {
            name: "POOL_ALLOWLIST",
            rule: (
              <>
                The snapshot&apos;s pool id (default <C>saucerswap-hbar-usdc-v2</C>) is in the mandate&apos;s allowed
                pools.
              </>
            ),
            limit: "parity.allowedPools",
          },
          {
            name: "NOTIONAL_CAP",
            rule: "The trade notional is at most the mandate cap. For a hedge, the notional is the absolute hedge size.",
            limit: "parity.maxNotionalUsd",
          },
          {
            name: "LTV_CAP",
            rule: "Projected loan-to-value after the action is at most the cap. Bonzo is not integrated, so this is 0 today.",
            limit: "parity.maxLtvBps",
          },
          {
            name: "SLIPPAGE_CEILING",
            rule: "The proposal's slippage is at most the mandate's ceiling.",
            limit: "parity.maxSlippageBps",
          },
          {
            name: "QUANT_AGREEMENT",
            rule: "A trade must be the same action the quant plan recommends. An LLM cannot trade against the model.",
            limit: "plan.recommendedAction",
          },
          {
            name: "POSITIVE_EV_GATE",
            rule: "A trade needs the plan's expected 24-hour net EV to reach the floor.",
            limit: "parity.minRebalanceEvUsd",
          },
          {
            name: "TREASURY_SURVIVAL",
            rule: "A trade needs the treasury to allow trading (THRIVING or CONSERVING).",
            limit: "treasury.tradingAllowed",
          },
        ]}
      />

      <H2 id="verdict">From checks to a verdict</H2>
      <UL>
        <li>
          If either of the first two checks fails, the final action is <C>PAUSE_ON_MANDATE</C> and{" "}
          <C>approved</C> is false.
        </li>
        <li>
          Otherwise, if any of the other six fails, the final action is <C>HOLD</C> and <C>approved</C> is false. A
          failed EV gate is reported as &quot;Insufficient EV ($x); refusing churn&quot;.
        </li>
        <li>
          Otherwise the proposal stands. <C>overriddenFromProposal</C> and <C>overrideReason</C> record any change.
        </li>
      </UL>
      <P>
        Only an approved <C>REBALANCE_RANGE</C> or <C>DELTA_HEDGE</C> reaches the executor, and the executor adds its own
        limits on top: <C>MAX_TRADE_USD</C> (default $5), <C>MIN_TRADE_USD</C> ($0.5), an HBAR fee reserve of 5 HBAR,
        and a fresh SaucerSwap quote that must not exceed <C>parity.maxSlippageBps</C>.
      </P>

      <H2 id="limits">Where the limits come from</H2>
      <P>
        The limits are text records on the agent&apos;s ENS name, read every cycle (see{" "}
        <A href="/docs/ens">ENS identity and mandate</A>). When a record is missing,{" "}
        <C>parseMandateTextRecords</C> in <C>contracts/ens/src/mandate.ts</C> uses a default; when ENS cannot be read at
        all, the mandate is inactive with every limit at 0.
      </P>
      <Table
        head={["Record", "Default if the record is missing", "Value .env.example publishes"]}
        minWidth={34}
        rows={[
          [<C key="a">parity.maxNotionalUsd</C>, "1000", <C key="a2">PARITY_MAX_NOTIONAL_USD=20</C>],
          [<C key="b">parity.maxSlippageBps</C>, "60", <C key="b2">PARITY_MAX_SLIPPAGE_BPS=60</C>],
          [<C key="c">parity.maxLtvBps</C>, "6500", <C key="c2">PARITY_MAX_LTV_BPS=6500</C>],
          [<C key="d">parity.minRebalanceEvUsd</C>, "0.01", <C key="d2">PARITY_MIN_REBALANCE_EV_USD=0.01</C>],
          [<C key="e">parity.allowedPools</C>, "saucerswap-hbar-usdc-v2", <C key="e2">PARITY_ALLOWED_POOLS=saucerswap-hbar-usdc-v2</C>],
        ]}
      />

      <H2 id="proof">The proof hash</H2>
      <P>
        The verdict is hashed over a canonical JSON payload: SHA-256 of the string below, in this key order, with each
        check written as <C>NAME:1</C> or <C>NAME:0</C>.
      </P>
      <Pre title="canonicalPayload · riskKernel.ts" lang="json">{`
{
  "poolId", "timestampMs", "saucerSwapPrice", "referencePrice",
  "proposalSource", "proposalAction", "finalAction",
  "toxicityScore", "expectedNetEvUsd", "projectedLtvBps",
  "mandateBlock",
  "checks": ["ENS_MANDATE_ACTIVE:1", "POOL_ALLOWLIST:1", ...]
}`}</Pre>
      <P>
        The hash goes to HCS inside <C>parity.decision.v1</C>, together with the pool, final action, approval, proposal
        source, toxicity score and regime, venue and reference prices, expected EV, LP edge and the names of the checks
        that failed. The same hash seeds the forecast id and is attached to every execution record, so a swap, a
        forecast and the verdict behind them can be matched up on-chain.
      </P>
      <Callout kind="caveat" title="HCS holds the hash, not every input">
        The decision message does not carry the proposal action, projected LTV or mandate block, so the hash cannot be
        rebuilt from HCS alone. For the latest cycle, <C>GET /status</C> returns all of it (<C>snapshot</C>,{" "}
        <C>latestDecision</C> and <C>mandate.updatedAtBlock</C>), which is enough to recompute and compare.
      </Callout>
    </DocArticle>
  );
}
