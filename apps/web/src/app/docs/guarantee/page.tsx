import type { Metadata } from "next";
import { A, C, Callout, DocArticle, H2, H3, OL, P, Pre, Table, UL } from "@/components/docs/prose";
import { MAINNET } from "@/components/docs/facts";

export const metadata: Metadata = { title: "Slippage guarantee" };

export default function Guarantee() {
  return (
    <DocArticle
      href="/docs/guarantee"
      title={
        <>
          A clearance with a <em>refund</em> behind it
        </>
      }
      lead={
        <>
          <strong>
            <C>POST /x402/protected-execute</C> sells a pre-trade clearance for an HBAR/USDC swap with a guaranteed
            maximum slippage; if the cleared swap slips more, <C>POST /guarantee/claim</C> checks the fill on the Mirror
            Node and refunds the fee in USDC on-chain.
          </strong>{" "}
          The clearance logic is <C>buildClearance</C> in <C>apps/x402-gateway/src/clearance.ts</C>; the claim is
          judged by <C>evaluateGuaranteeClaim</C> in <C>packages/quant-kernel/src/guarantee.ts</C>.
        </>
      }
    >
      <H2 id="clearance">What a clearance checks</H2>
      <P>
        The gateway reads the live pool <C>{MAINNET.executionPoolContractId}</C> from the SaucerSwap API (cached for 10
        seconds) and prices your swap on it with <C>estimateSwapImpact</C>: the LP fee plus the average-price impact,
        which is exact inside the active liquidity range. The guarantee is then fixed as:
      </P>
      <Pre title="buildClearance" lang="ts">{`
guaranteedMaxSlippageBps = ceil(min(your maxSlippageBps,
                                    expected all-in cost + quote.maxSafeSlippageBps))`}</Pre>
      <P>The trade is cleared only if none of these apply:</P>
      <Table
        head={["Reason", "Why"]}
        minWidth={34}
        rows={[
          ["Risk agent offline: no fresh toxicity read", "The agent has not pushed within three poll intervals plus 30 s"],
          ["Desk mandate inactive", "The ENS mandate is paused, revoked or unverified"],
          ["Toxic flow: wait or split into N clips", "The regime is TOXIC (score 65 or more)"],
          ["Order crosses multiple liquidity ranges: split the order", "The trade would move the price more than 60 ticks"],
          ["Expected all-in cost exceeds your tolerance", "Fee plus impact is above your maxSlippageBps"],
          ["Notional above guarantee cap", <>Notional over <C key="a">CLEARANCE_MAX_NOTIONAL_USD</C> (default $1000)</>],
        ]}
      />
      <P>
        A clearance gets an id <C>clr_</C> plus 20 hex characters, returned in the body and in the{" "}
        <C>x-parity-clearance-id</C> header, and is valid for <C>CLEARANCE_TTL_MS</C> (default 120000, two minutes).
        Once the x402 payment settles, the gateway binds the paying account to it and publishes{" "}
        <C>parity.clearance.v1</C> to the P&amp;L topic.
      </P>

      <H2 id="claim">Claiming</H2>
      <OL>
        <li>
          Execute the swap from <strong>the account that paid for the clearance</strong>, before{" "}
          <C>guarantee.validUntilMs</C>.
        </li>
        <li>
          Wait a few seconds for the Mirror Node, then <C>POST /guarantee/claim</C> with{" "}
          <C>{`{ clearanceId, transactionId }`}</C>. Both <C>0.0.x@secs.nanos</C> and <C>0.0.x-secs-nanos</C> work. The
          gateway retries the Mirror Node lookup up to four times.
        </li>
        <li>The gateway rebuilds your fill from the transaction record and compares it with the pool mid it recorded.</li>
      </OL>
      <H3>How the fill is judged</H3>
      <UL>
        <li>The clearance must be OPEN and cleared, and the transaction must exist and be SUCCESS.</li>
        <li>The transaction&apos;s payer must be the clearance holder.</li>
        <li>Its consensus time must fall between the clearance&apos;s issue and expiry.</li>
        <li>
          It must be an HBAR to USD swap for that account: HBAR and USDC move in opposite directions. WHBAR (
          <C>{MAINNET.whbarTokenId}</C>) counts as HBAR, and the network fee the account paid is netted out.
        </li>
      </UL>
      <P>
        Realised slippage is measured against the pool mid at clearance time, so it includes the LP fee, the impact and
        any drift since. Above the guarantee means <C>REFUNDED</C>; within it means <C>HONORED</C>.
      </P>
      <Table
        head={["Result", "HTTP", "What happens"]}
        minWidth={34}
        rows={[
          ["REFUNDED", "200", "The fee is sent back in the asset and amount you paid, a GUARANTEE_REFUND cost is booked, refundTx is returned"],
          ["HONORED", "200", "Nothing is owed; the clearance is closed"],
          ["REJECTED", "422", "The claim is invalid; the clearance stays open for a valid claim"],
          ["REFUNDED + error", "502", "The refund is owed but the transfer failed; the clearance is not closed"],
          ["(no result)", "404 / 409", "Unknown clearance; payment not settled yet; or a claim already in progress"],
        ]}
      />
      <P>
        Each clearance can be closed once. Every final result is published as <C>parity.refund.v1</C> with the swap
        transaction, realised and guaranteed slippage, and the refund transaction if there was one.
      </P>

      <Callout kind="honest" title="What the guarantee is, and is not">
        <p>
          The refund is the clearance fee, not your slippage loss. A clearance that comes back <C>cleared: false</C> is
          still a paid answer, and it cannot be claimed. The claim checks the payer, the time window and the direction
          of the swap, not that the size matches the request, so execute the trade you asked about. Large orders that
          cross ranges are refused rather than estimated.
        </p>
      </Callout>
      <P>
        The plugin wraps both steps in <C>parity_check_swap_safety</C> and <C>parity_claim_guarantee</C>; see{" "}
        <A href="/docs/plugin">Hedera Agent Kit plugin</A>.
      </P>
    </DocArticle>
  );
}
