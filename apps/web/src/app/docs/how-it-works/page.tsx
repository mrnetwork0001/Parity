import type { Metadata } from "next";
import { A, C, Callout, DocArticle, H2, H3, OL, P, Stages, Table } from "@/components/docs/prose";
import { MAINNET, POLL_MS } from "@/components/docs/facts";

export const metadata: Metadata = { title: "How it works" };

export default function HowItWorks() {
  return (
    <DocArticle
      href="/docs/how-it-works"
      title={
        <>
          One cycle, <em>end</em> to end
        </>
      }
      lead={
        <>
          <strong>
            Every 60 seconds the agent observes the market, scores it, plans, lets an optional LLM propose, and lets the
            risk kernel decide; the verdict is hashed and anchored to HCS before any swap is sent.
          </strong>{" "}
          The loop is <C>runAgentCycle</C> in <C>apps/agent/src/index.ts</C>. The gateway never decides anything: it
          serves the agent&apos;s latest state and sells it over x402.
        </>
      }
    >
      <H2 id="loop">The loop</H2>
      <Stages
        items={[
          {
            title: "Observe",
            meta: "feeds.ts",
            body: (
              <>
                <C>collectMarketContext</C> pulls the SaucerSwap V2 pool, Kraken 5-minute candles, CoinGecko, and the
                desk&apos;s balances from the Mirror Node. Every field gets a provenance label.
              </>
            ),
          },
          {
            title: "Score and plan",
            meta: "quant-kernel",
            body: (
              <>
                <C>scorePoolToxicity</C> gives a 0 to 100 toxicity score and a regime; <C>buildRebalancePlan</C> ranks
                seven range widths by 24-hour expected value net of LVR and churn.
              </>
            ),
          },
          {
            title: "Propose",
            meta: "strategist.ts",
            body: (
              <>
                <C>generateStrategistProposal</C> asks an OpenAI-compatible model for one JSON action, only when a key is
                set and the treasury is THRIVING. Otherwise the quant plan is the proposal.
              </>
            ),
          },
          {
            title: "Dispose",
            meta: "riskKernel.ts",
            body: (
              <>
                <C>evaluateDecision</C> runs eight guardrails, picks the final action and hashes the verdict with
                SHA-256.
              </>
            ),
          },
          {
            title: "Act and publish",
            meta: "executor.ts",
            body: (
              <>
                Anchor the verdict to HCS, swap if approved, commit and score forecasts, drive the Uniswap hook, book
                costs, and push the snapshot to the gateway.
              </>
            ),
          },
        ]}
      />

      <H2 id="one-decision">The life of one decision</H2>
      <P>
        This follows a single cycle through the code in the order it runs. The timings are the defaults from{" "}
        <C>apps/agent/src/config.ts</C>. No run log ships with the repository, so there are no real transaction ids
        here; on a running deployment each step below shows up on the decision topic and in <A href="/app">/app</A>.
      </P>

      <H3>1. Read the market and the mandate, in parallel</H3>
      <P>
        <C>collectMarketContext</C> and <C>readEnsMandate</C> start together. The market side fetches{" "}
        <C>/v2/pools</C> from SaucerSwap and picks pool <C>{MAINNET.executionPoolContractId}</C>, whose mid price comes
        from <C>sqrtPriceX96</C>. Signals always come from the mainnet pool unless <C>SIGNAL_NETWORK</C> says otherwise,
        even when the desk trades on testnet. Kraken&apos;s <C>HBARUSD</C> 5-minute candles give 288 log returns (the
        last 24 hours, minus the candle still forming) and the volume for order flow; the reference price is the median
        of Kraken and CoinGecko. The fee APR comes from the pool&apos;s hourly volume and TVL over the last 24 hours,
        and the desk&apos;s HBAR and USDC come from the Mirror Node.
      </P>
      <P>
        If the pool itself cannot be read, the cycle throws (no price, no decision) and the loop tries again after one
        poll interval. Anything else degrades out loud: no candles means the volatility prior of 25%, no fee data means a
        fee APR of 0, which keeps the desk out of the pool. Each fallback is written into <C>provenance</C> and{" "}
        <C>warnings</C>.
      </P>

      <H3>2. Work out the runway</H3>
      <P>
        <C>computeTreasuryState</C> values the balances at the pool mid and divides by the net daily burn of the last
        24 hours, using the agent&apos;s own costs plus the revenue the gateway reported on the previous push. The
        result is a survival mode that decides whether the LLM may run and whether trading is allowed. See{" "}
        <A href="/docs/survival">Survival economics</A>.
      </P>

      <H3>3. Propose</H3>
      <P>
        The strategist builds the quant proposal first. It calls the model only if <C>OPENAI_API_KEY</C> is set and the
        treasury allows LLM spend, with temperature 0.1, JSON output and a 15-second timeout. The reply must pass a zod
        schema (slippage 1 to 200 bps, a rationale up to 600 characters); anything else falls back to the quant
        proposal. A call that returned is booked as an <C>LLM_INFERENCE</C> cost of <C>LLM_CALL_COST_USD</C> (default
        $0.0025), marked off-chain.
      </P>

      <H3>4. Dispose</H3>
      <P>
        <C>evaluateDecision</C> recomputes the quote and plan itself, so the LLM cannot feed it different numbers, then
        runs the eight checks. A failed mandate or pool check gives <C>PAUSE_ON_MANDATE</C>; any other failure gives{" "}
        <C>HOLD</C>. The result carries a <C>decisionProofHash</C>. Details on <A href="/docs/risk-kernel">Risk kernel</A>.
      </P>

      <H3>5. Anchor, then act</H3>
      <P>
        <C>anchorDecision</C> publishes <C>parity.decision.v1</C> to the decision topic first. If the survival mode
        changed since the last cycle, a <C>parity.mode.v1</C> message follows. Only then does{" "}
        <C>executeApprovedAction</C> run: it trades only an approved <C>REBALANCE_RANGE</C> or <C>DELTA_HEDGE</C>,
        sizes the swap toward 50/50 value, and stays a dry run unless <C>LIVE_EXECUTION=true</C>. On a live run it asks
        the SaucerSwap plugin for a quote, refuses if the quoted all-in cost is above the mandate&apos;s slippage cap,
        swaps with <C>swap_v2_tool</C>, reads the network fee back from the Mirror Node, books a <C>SWAP_COST</C>, and
        publishes <C>parity.execution.v1</C>.
      </P>

      <H3>6. Forecast, hook, books, push</H3>
      <OL>
        <li>
          Forecasts whose one-hour horizon has passed are scored against the current reference price and published as{" "}
          <C>parity.score.v1</C>. If 15 minutes have passed since the last forecast and there are more than 10 returns,
          a new <C>parity.prediction.v1</C> goes out.
        </li>
        <li>
          The Uniswap hook publisher sends <C>setToxicityOracle(score, paused)</C> when the score moved by 5 or more,
          the pause flag flipped, or 10 minutes passed.
        </li>
        <li>
          HCS fees are summed and booked as one <C>HEDERA_GAS</C> entry every 10 minutes; every new ledger entry is
          published as <C>parity.pnl.v1</C>.
        </li>
        <li>
          <C>pushToGateway</C> posts the snapshot, mandate, decision, ledger, forecasts, executions and hook status to{" "}
          <C>/internal/snapshot</C>. The gateway answers with the merged economics, track record, prices and its last 24
          hours of revenue, which the agent uses on the next cycle.
        </li>
      </OL>
      <P>
        The memory is saved to <C>.parity/agent-state.json</C> and the next cycle starts after{" "}
        <C>POLL_INTERVAL_MS</C> (60000) times the mode&apos;s cadence multiplier: 1, 2, 4 or 8.
      </P>

      <Callout kind="honest" title="Shutdown means silence">
        In SHUTDOWN mode the agent still decides every cycle, but it publishes nothing to HCS and writes nothing to the
        hook, because both cost money. The gateway keeps selling quotes.
      </Callout>

      <H2 id="at-a-glance">The app at a glance</H2>
      <P>
        <A href="/app">/app</A> polls <C>GET /status</C> every {POLL_MS / 1000} seconds. This is what that response
        holds, field by field (<C>apps/x402-gateway/src/app.ts</C>).
      </P>
      <Table
        head={["Field", "What it holds"]}
        minWidth={32}
        rows={[
          [<C key="a">snapshot</C>, "The latest market snapshot, with a provenance label per input"],
          [<C key="b">latestDecision</C>, "Quote, plan, the eight checks, final action and proof hash"],
          [<C key="c">mandate</C>, <>The ENS mandate as last read, plus <C>ensSource</C> and <C>ensProfile</C></>],
          [<C key="d">economics</C>, "Revenue, costs, margin, builder-excluded revenue, unique external payers"],
          [<C key="e">treasury</C>, "Balances, burn and revenue rates, runway, survival mode"],
          [<C key="f">pricing</C>, "The live x402 prices and the multipliers behind them"],
          [<C key="g">trackRecord</C>, "Hit rate, calibration gap, credibility; the last 50 predictions and scores"],
          [<C key="h">guarantees</C>, "Issued, cleared, claimed, honored and refunded counts; the last 50 clearances"],
          [<C key="i">executions</C>, "The last 50 execution records (live, dry run or blocked)"],
          [<C key="j">ledger</C>, "The last 100 ledger entries"],
          [<C key="k">hook</C>, "The last hook publish result: status, reason, tx hash, explorer link"],
          [<><C>agentOnline</C>, <C>bootstrap</C></>, "Whether the agent pushed recently, and whether any real data has arrived yet"],
        ]}
      />
      <P>
        <C>agentOnline</C> is true while the last push is younger than three poll intervals plus 30 seconds. Until the
        first push, <C>bootstrap</C> is true and every number is a placeholder.
      </P>
    </DocArticle>
  );
}
