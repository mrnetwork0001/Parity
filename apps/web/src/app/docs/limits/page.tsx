import type { Metadata } from "next";
import { A, C, DocArticle, Facts, H2, H3, P, Table } from "@/components/docs/prose";

export const metadata: Metadata = { title: "Limits and FAQ" };

const tag = (kind: "ok" | "warn" | "off" | "info" | "signal", word: string) => (
  <span className={`tag tag--${kind}`}>{word}</span>
);

export default function Limits() {
  return (
    <DocArticle
      href="/docs/limits"
      title={
        <>
          What is real, and what is <em>not</em> yet
        </>
      }
      lead={
        <>
          <strong>
            The market data, the risk kernel, the x402 payments, the HCS record and the guarantee refunds are real; LP
            positions, Bonzo borrowing and the deployed Uniswap hook are not built or not shipped yet, and live trading is
            off until you turn it on.
          </strong>{" "}
          This page labels every part, so the real parts can be taken at their word.
        </>
      }
    >
      <H2 id="real-or-preview">Real or preview</H2>
      <Table
        head={["Part", "Status", "Detail"]}
        minWidth={40}
        rows={[
          ["Market data", tag("ok", "Real"), "SaucerSwap V2, Kraken, CoinGecko and the Mirror Node, read live each cycle, with a provenance label per field"],
          ["Missing inputs", tag("info", "Degraded"), "No candles: a 25% volatility prior. No fee data: fee APR 0, so the desk stays out. Each is labelled"],
          ["Risk kernel and proof hash", tag("ok", "Real"), "Deterministic, recomputed each cycle, hash published to HCS"],
          ["Swaps", tag("warn", "Dry run by default"), <>Real SaucerSwap swaps only with <C key="a">LIVE_EXECUTION=true</C>, an operator key and <C key="b">SAUCERSWAP_API_KEY</C></>],
          ["LLM strategist", tag("info", "Optional"), <>Off without <C key="c">OPENAI_API_KEY</C>, and off outside THRIVING; the quant plan is used instead</>],
          ["LLM cost", tag("warn", "Estimated"), <>Card-billed, booked at <C key="d">LLM_CALL_COST_USD</C> per call and marked off-chain</>],
          ["LP position", tag("off", "Not built"), "The range is a target in agent memory; no position NFT is minted, so no LP fees are earned"],
          ["Bonzo borrowing", tag("off", "Not integrated"), "Collateral and debt are fixed at 0, so the LTV check always sees 0"],
          ["x402 revenue", tag("ok", "Real"), "USDC payments settled by Blocky402, each booked with its transaction id"],
          ["Builder wallet payments", tag("info", "Excluded"), <>Booked but left out of revenue, payer count and runway (operator plus <C key="e">BUILDER_ACCOUNT_IDS</C>)</>],
          ["Slippage guarantee", tag("ok", "Real"), "Fills read from the Mirror Node; refunds are Hedera transfers of the fee"],
          ["Price impact", tag("info", "Approximate"), "Exact inside one liquidity range; orders crossing ranges are refused"],
          ["Track record", tag("warn", "Starts empty"), "Real forecasts and scores on HCS, but a new deployment has none and credibility sits at 50"],
          ["Gateway before the first push", tag("warn", "Placeholder"), <>bootstrap is true, numbers are placeholders, paid routes answer 503</>],
          ["ENS mandate in fallback mode", tag("warn", "Local dev only"), <><C key="f">ENS_MANDATE_READ_MODE=fallback</C> gives an always-active default mandate that is not read from ENS; <C key="g">ensSource</C> says local-fallback</>],
          ["Uniswap v4 hook", tag("off", "Not deployed"), "Contract and 15 Foundry tests are real; no deployment is recorded, and the demo pool uses mock tokens"],
          ["ENS and ERC-8004 standards", tag("info", "Drafts"), "ENSIP-25, 26, 28, 31 and ERC-8004 are drafts; x402 and ucp endpoint keys are Parity extensions"],
          ["Forecast scoring time", tag("info", "Up to one poll late"), "Scored at the first cycle after the horizon, against that cycle's reference price"],
        ]}
      />

      <H2 id="keys">Keys and data</H2>
      <Facts>
        <li>
          The operator key (<C>HEDERA_OPERATOR_KEY</C>) is read only by the agent, the gateway and the repo scripts, from
          the repo-root <C>.env</C>. The web app never sees it.
        </li>
        <li>
          The gateway signs two kinds of transaction with it: HCS messages and guarantee refunds. The agent signs HCS
          messages and, when live, SaucerSwap swaps.
        </li>
        <li>
          A buyer&apos;s key, in the plugin, signs only the x402 USDC transfer named in the 402 challenge, and only if
          the price is under <C>maxPaymentUsd</C>. It is never put in a prompt.
        </li>
        <li>
          The ENS owner key is used only by the setup scripts; the agent key can write <C>parity.*</C> records only if
          the owner delegated them.
        </li>
        <li>
          The gateway stores no user data beyond what a payment reveals: the payer account, the transaction id and the
          clearance. All of it is also public on HCS.
        </li>
      </Facts>

      <H2 id="known">Known limitations</H2>
      <Facts>
        <li>
          The SaucerSwap plugin&apos;s swap has no <C>amountOutMinimum</C>. The desk quotes right before swapping and caps
          size, but the price can still move between quote and fill.
        </li>
        <li>The guarantee refunds the fee, not the slippage loss, and a not-cleared answer is still paid for.</li>
        <li>
          When <C>INTERNAL_SYNC_SECRET</C> is unset, <C>/internal/snapshot</C> accepts pushes from this machine only. An
          agent on another host needs the secret on both sides.
        </li>
        <li>Runway looks back 24 hours only, and LLM costs are estimates.</li>
        <li>One pool, HBAR/USDC on SaucerSwap V2. Multi-pool coverage is on the roadmap.</li>
      </Facts>

      <H2 id="faq">FAQ</H2>
      <H3>Is it trading real money right now?</H3>
      <P>
        Only a deployment with <C>LIVE_EXECUTION=true</C>, an operator key and a SaucerSwap key trades. Every execution
        record says which it was: <C>live-hedera</C>, <C>dry-run</C> or <C>blocked</C>. Check <C>executions</C> on{" "}
        <C>GET /status</C> or the decision topic for <C>parity.execution.v1</C> messages.
      </P>
      <H3>Can the LLM make it do something stupid?</H3>
      <P>
        It can propose something stupid. The kernel rejects any trade the quant plan does not also recommend, any trade
        below the EV floor or outside the mandate, and any trade the treasury cannot afford. See{" "}
        <A href="/docs/risk-kernel">Risk kernel</A>.
      </P>
      <H3>Who can stop it?</H3>
      <P>
        The owner of the ENS name, by setting <C>parity.paused</C> or <C>parity.revoked</C> to <C>true</C>. The agent
        stops trading on its next read and pauses the Uniswap hook. If the name cannot be read for more than five
        minutes, it stops on its own.
      </P>
      <H3>Why did my quote return 503?</H3>
      <P>
        The agent has not pushed a snapshot yet (the gateway is in bootstrap), or, for <C>protected-execute</C>, the
        SaucerSwap pool could not be read. You were not charged.
      </P>
      <H3>Why is credibility 50?</H3>
      <P>
        Credibility starts at 50 and moves toward the calibration score as forecasts are scored, fully after 50. See{" "}
        <A href="/docs/track-record">Track record</A>.
      </P>
      <H3>Does the guarantee cover my loss?</H3>
      <P>
        No. If your cleared swap slips more than guaranteed, you get the clearance fee back on-chain. It is a signal
        that Parity stands behind the number, not insurance on the trade.
      </P>
    </DocArticle>
  );
}
