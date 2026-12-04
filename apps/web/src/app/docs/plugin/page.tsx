import type { Metadata } from "next";
import { A, C, Callout, DocArticle, H2, OL, P, Pre, Table, UL } from "@/components/docs/prose";
import { MAINNET, PRICING, examplePrice } from "@/components/docs/facts";

export const metadata: Metadata = { title: "Hedera Agent Kit plugin" };

export default function Plugin() {
  return (
    <DocArticle
      href="/docs/plugin"
      title={
        <>
          Risk checks in <em>one</em> line
        </>
      }
      lead={
        <>
          <strong>
            <C>@parity/hedera-agent-kit-plugin</C> gives any Hedera Agent Kit v4 agent four tools to discover Parity,
            buy a toxicity quote, buy a guaranteed swap clearance and claim the guarantee, paid per call in USDC with a
            hard client-side spend cap.
          </strong>{" "}
          The source is <C>packages/parity-plugin</C>. It also exports <C>ParityClient</C> for agents that do not use
          Agent Kit.
        </>
      }
    >
      <H2 id="install">Install</H2>
      <Pre title="install" lang="bash">{`
pnpm add @parity/hedera-agent-kit-plugin @hashgraph/hedera-agent-kit @hiero-ledger/sdk`}</Pre>
      <P>
        The paying account needs a little USDC (<C>{MAINNET.x402UsdcTokenId}</C> on mainnet) and must be associated with
        it.
      </P>
      <Pre title="quick start" lang="ts">{`
import { createParityPlugin } from "@parity/hedera-agent-kit-plugin";

const parity = createParityPlugin({
  gatewayUrl: process.env.PARITY_GATEWAY_URL!,
  payer: { accountId: process.env.HEDERA_ACCOUNT_ID!, privateKey: process.env.HEDERA_PRIVATE_KEY! },
});

// Next to your other plugins:
const configuration = { plugins: [saucerSwapPlugin, parity], context: { accountId, mode: AgentMode.AUTONOMOUS } };`}</Pre>

      <H2 id="tools">Tools</H2>
      <Table
        head={["Tool", "Cost", "When to call", "Parameters"]}
        minWidth={44}
        rows={[
          [<C key="a">parity_get_agent_card</C>, "Free", "Discovery: identity, prices, guarantee policy, track record", "none"],
          [
            <C key="b">parity_check_swap_safety</C>,
            `about ${examplePrice(PRICING.weights["protected-execute"])}`,
            "Before every swap. Returns cleared, reasons, clearanceId, expected cost, toxicity, split count, guarantee terms and ready-made swap_v2_tool params",
            <>
              <C>side</C> (<C>SELL_HBAR</C> = HBAR in, <C>BUY_HBAR</C> = USDC in), <C>amountIn</C>,{" "}
              <C>maxSlippageBps</C>, <C>callerAgentId?</C>
            </>,
          ],
          [
            <C key="c">parity_claim_guarantee</C>,
            "Free",
            "After a cleared swap, once the Mirror Node has it (about 6 s)",
            <>
              <C>clearanceId</C>, <C>transactionId</C>
            </>,
          ],
          [
            <C key="d">parity_get_toxicity_quote</C>,
            `about ${examplePrice(PRICING.weights["toxicity-quote"])}`,
            "Market context: whether to trade at all, LP ranges. No guarantee",
            <C key="d2">pair?</C>,
          ],
        ]}
      />
      <P>
        Prices are the gateway&apos;s live prices; the figures above are the calm-market defaults. Every tool returns the
        Agent Kit envelope <C>{`{ raw, humanMessage }`}</C>. Failures come back as <C>raw.status: &quot;ERROR&quot;</C>{" "}
        with a stable <C>raw.code</C>: <C>SPEND_CAP_EXCEEDED</C>, <C>PAYER_REQUIRED</C>, <C>UNSUPPORTED_PAYMENT</C>,{" "}
        <C>PAYMENT_FAILED</C>, <C>HTTP_ERROR</C>, <C>INVALID_RESPONSE</C> or <C>INVALID_PARAMS</C>. The two paid tools
        are listed in <C>PARITY_PAID_TOOLS</C> and declare <C>toolType: &quot;transaction&quot;</C>, so Agent Kit
        policies that gate state-changing tools gate them too.
      </P>

      <H2 id="options">Options</H2>
      <Table
        head={["Option", "Default", "Meaning"]}
        minWidth={36}
        rows={[
          [<C key="a">gatewayUrl</C>, "required", "The Parity gateway base URL"],
          [
            <C key="b">payer</C>,
            "none",
            "{ accountId, privateKey, keyType? }. Use the account that signs your swaps: the guarantee only covers swaps from the paying account. Without a payer, paid tools only report their price",
          ],
          [<C key="c">network</C>, <C key="c2">hedera:mainnet</C>, "Or hedera:testnet"],
          [<C key="d">maxPaymentUsd</C>, "0.25", "Hard per-call spend cap in USD"],
          [<C key="e">callerAgentId</C>, "none", "Default id sent with each clearance request"],
          [<><C>fetch</C> / <C>client</C></>, "global fetch", "A custom transport, or your own ParityClient"],
        ]}
      />

      <H2 id="spend-cap">The spend cap</H2>
      <UL>
        <li>
          <C>maxPaymentUsd</C> is enforced before anything is signed, by <C>@x402/core</C>&apos;s{" "}
          <C>SpendControls</C> (<C>maxAmountPerPayment</C>), against the price in the gateway&apos;s 402 challenge. Above
          the cap the call fails with <C>SPEND_CAP_EXCEEDED</C> and nothing is paid, so a misbehaving gateway cannot
          charge more than the cap per call.
        </li>
        <li>Only assets <C>@x402/hedera</C> can price in USD are accepted; a challenge in HBAR is refused.</li>
        <li>
          The cap is per call, not per day. Pair it with a payer account that holds a small USDC float, or an Agent Kit
          policy on <C>PARITY_PAID_TOOLS</C>.
        </li>
      </UL>

      <H2 id="flow">The guarantee, from the plugin</H2>
      <OL>
        <li>
          <C>parity_check_swap_safety</C> pays for a clearance. If <C>cleared</C>, execute the same trade from the paying
          account before <C>guarantee.validUntilMs</C>, for example with <C>swap_v2_tool</C> and{" "}
          <C>raw.executeWith.params</C>.
        </li>
        <li>
          Call <C>parity_claim_guarantee</C> with the clearance id and the swap&apos;s transaction id. The answer is{" "}
          <C>REFUNDED</C>, <C>HONORED</C> or <C>REJECTED</C>. Claiming is free, so always claim.
        </li>
        <li>
          If the trade is not cleared, do not execute it as asked: trade smaller, split it into{" "}
          <C>recommendedSplitCount</C> pieces, raise <C>maxSlippageBps</C> above the expected cost, or wait.
        </li>
      </OL>

      <H2 id="client">Standalone client</H2>
      <Pre title="ParityClient" lang="ts">{`
import { ParityClient } from "@parity/hedera-agent-kit-plugin";

const parity = new ParityClient({ gatewayUrl, payer: { accountId, privateKey }, maxPaymentUsd: 0.1 });
const { data, clearanceId } = await parity.checkSwapSafety({ side: "SELL_HBAR", amountIn: 10, maxSlippageBps: 80 });
// execute the swap from accountId, then:
const claim = await parity.claimGuarantee({ clearanceId: clearanceId!, transactionId });`}</Pre>
      <P>
        Other methods: <C>getAgentCard</C>, <C>getToxicityQuote</C>, <C>getRebalancePlan</C>, <C>getPrice</C> (reads
        the 402 challenge without paying), <C>getHealth</C>, <C>getTrackRecord</C>, <C>listGuarantees</C> and{" "}
        <C>getClearance</C>.
      </P>

      <H2 id="demo">Buyer-agent demo</H2>
      <P>
        <C>examples/buyer-agent.ts</C> is a counterparty trader built on Agent Kit with <C>saucerSwapPlugin</C> and this
        plugin. It fetches the card, buys a clearance for a tiny swap, optionally executes it, waits about 6 seconds and
        claims.
      </P>
      <Pre title="from the repo root" lang="bash">{`
BUYER_ACCOUNT_ID=0.0.x BUYER_PRIVATE_KEY=... pnpm demo:buyer               # pays for a clearance, never swaps
BUYER_ACCOUNT_ID=0.0.x BUYER_PRIVATE_KEY=... pnpm demo:buyer -- --execute  # real 1 HBAR -> USDC swap, then claims`}</Pre>
      <P>
        Use an account that is not the operator and not in <C>BUILDER_ACCOUNT_IDS</C>, or the payment is booked but not
        counted as revenue. More ways to integrate are on <A href="/docs/agents">Agents and integrations</A>.
      </P>

      <Callout kind="note" title="Which card the tool reads">
        <C>getAgentCard</C> fetches the UCP card at <C>/ucp.json</C> (also served at <C>/.well-known/ucp</C>), which
        carries the live prices, audit topics, guarantee policy and track record. <C>/agent.json</C> is the ERC-8004
        registration file and has none of those.
      </Callout>
    </DocArticle>
  );
}
