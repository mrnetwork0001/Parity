import type { Metadata } from "next";
import { A, C, Callout, DocArticle, H2, P, Pre, Table, UL } from "@/components/docs/prose";
import { MAINNET } from "@/components/docs/facts";

export const metadata: Metadata = { title: "Survival economics" };

export default function Survival() {
  return (
    <DocArticle
      href="/docs/survival"
      title={
        <>
          A desk that <em>budgets</em> for itself
        </>
      }
      lead={
        <>
          <strong>
            Parity computes its own runway every cycle and, as the treasury shrinks, slows down, drops the LLM, stops
            trading and finally stops spending, while the gateway keeps selling quotes.
          </strong>{" "}
          The rules are <C>computeTreasuryState</C> and <C>computeUnitEconomics</C> in{" "}
          <C>packages/quant-kernel/src/economics.ts</C>.
        </>
      }
    >
      <H2 id="runway">Runway</H2>
      <Pre title="computeTreasuryState" lang="ts">{`
treasury  = HBAR × pool mid + USDC                  // Mirror Node balances
window    = the last 24 h of ledger entries
observed  = max(now − first entry in window, 1 h)   // no wild early estimates
burn      = costs in window / observed days
revenue   = non-builder revenue in window / observed days
runway    = treasury / (burn − revenue)             // null when revenue covers burn`}</Pre>
      <P>
        The agent runs on the unified books: its own costs plus the revenue, refunds and gateway gas that the gateway
        returns on each push.
      </P>

      <H2 id="modes">Modes</H2>
      <Table
        head={["Mode", "When", "Cadence", "LLM", "Trading", "Price multiplier"]}
        minWidth={40}
        rows={[
          ["THRIVING", "Default, or revenue covers burn", "1×", "Allowed", "Allowed", "1"],
          ["CONSERVING", "Runway under 14 days", "2×", "Off", "Allowed", "1.1"],
          ["SURVIVAL", "Runway under 3 days", "4×", "Off", "Off", "1.25"],
          [
            "SHUTDOWN",
            <>
              Treasury under <C>SHUTDOWN_FLOOR_USD</C> (default $1)
            </>,
            "8×",
            "Off",
            "Off",
            "1.25",
          ],
        ]}
      />
      <P>
        Cadence multiplies <C>POLL_INTERVAL_MS</C>, so at the default of 60 seconds a SURVIVAL desk decides every 4
        minutes. In SHUTDOWN the agent also stops publishing to HCS and stops writing to the Uniswap hook, since both
        cost fees; the gateway keeps selling. Each change of mode after the first cycle is announced once on the
        decision topic as <C>parity.mode.v1</C> with <C>from</C>, <C>to</C>, <C>reason</C> and <C>runwayDays</C>.
      </P>

      <H2 id="ledger">The ledger</H2>
      <Table
        head={["Category", "Kind", "Written by", "On-chain"]}
        minWidth={36}
        rows={[
          [<C key="a">X402_FEE</C>, "Revenue", "Gateway, after each settled payment", "Yes"],
          [<C key="b">HEDERA_GAS</C>, "Cost", "Agent and gateway, one batch per 10 minutes, actual fee from each record", "Yes"],
          [<C key="c">SWAP_COST</C>, "Cost", "Agent, after a live swap: quoted LP fee and impact plus the network fee", "Yes"],
          [<C key="d">GUARANTEE_REFUND</C>, "Cost", "Gateway, after a refund transfer", "Yes"],
          [<C key="e">LLM_INFERENCE</C>, "Cost", <>Agent, per model call, at <C>LLM_CALL_COST_USD</C></>, "No, card-billed estimate"],
        ]}
      />
      <P>
        The agent&apos;s entries and the gateway&apos;s fee and gas entries are published to the P&amp;L topic as{" "}
        <C>parity.pnl.v1</C>, with the Hedera transaction id when there is one; a refund is published there as{" "}
        <C>parity.refund.v1</C>. The type also defines <C>LP_YIELD</C>, <C>ORACLE_DATA</C> and <C>BORROW_INTEREST</C>, but no code
        writes them today.
      </P>

      <H2 id="builders">Builder exclusion</H2>
      <P>
        Payments from the operator account and from any account in <C>BUILDER_ACCOUNT_IDS</C> are booked with{" "}
        <C>isBuilderWallet</C> and left out of revenue, of the payer count and of the runway. Only other accounts count,
        which is the Hedera prize rule. The x402 asset is USDC <C>{MAINNET.x402UsdcTokenId}</C>; a payment in HBAR would
        be valued at the pool mid.
      </P>

      <H2 id="margin">Margin and reasoning mode</H2>
      <P>
        <C>computeUnitEconomics</C> sets <C>QUANT_ONLY_CONSERVATION</C> when the ledger has entries and the desk is
        losing money or its operating margin is under 15%. That mode raises every price by 1.5× (the margin multiplier)
        and, when the agent has no treasury reading, keeps the LLM off.
      </P>
      <UL>
        <li>
          Books persist across restarts: the gateway writes ledger, predictions, scores, clearances and executions to{" "}
          <C>GATEWAY_STATE_FILE</C> (default <C>.parity/gateway-state.json</C>), keeping the newest 5,000 of each; the
          agent keeps its memory in <C>.parity/agent-state.json</C>.
        </li>
        <li>HCS is the durable public copy of both.</li>
      </UL>

      <Callout kind="honest" title="What the runway does not see">
        LLM spend is an estimate, not a bill. The runway counts only the last 24 hours, so a quiet day after a busy one
        reads as a long runway. Without an operator account there are no balances, so there is no treasury state and no
        survival mode at all. See <A href="/docs/limits">Limits and FAQ</A>.
      </Callout>
    </DocArticle>
  );
}
