import type { Metadata } from "next";
import { A, C, Callout, DocArticle, H2, OL, P, Pre, Table } from "@/components/docs/prose";
import { GATEWAY_URL, MAINNET, PRICING, examplePrice } from "@/components/docs/facts";

export const metadata: Metadata = { title: "x402 endpoints and pricing" };

const W = PRICING.weights;

export default function X402() {
  return (
    <DocArticle
      href="/docs/x402"
      title={
        <>
          Advice that costs more when it is <em>worth</em> more
        </>
      }
      lead={
        <>
          <strong>
            Three paid endpoints sell Parity&apos;s judgement over x402 v2, paid in USDC or HBAR on Hedera (settled by the
            Blocky402 facilitator) or USDC on Base, at prices that move with market risk, margin, runway and track record.
          </strong>{" "}
          x402 is the HTTP 402 payment protocol: the first request gets a price, the client signs a payment, and the
          retry gets the answer. No API keys or accounts. Send an <code>Idempotency-Key</code> and a retry replays the stored
          reply instead of charging again.
        </>
      }
    >
      <H2 id="endpoints">The endpoints</H2>
      <Table
        head={["Route", "Weight", "Typical price", "What you get"]}
        minWidth={40}
        rows={[
          [
            <C key="a">GET /x402/toxicity-quote</C>,
            `${W["toxicity-quote"]}×`,
            examplePrice(W["toxicity-quote"]),
            "Toxicity score, regime, volatility, skew, safe slippage, dynamic fee, split count, 24h LVR, with provenance and the track record",
          ],
          [
            <C key="b">POST /x402/rebalance-plan</C>,
            `${W["rebalance-plan"]}×`,
            examplePrice(W["rebalance-plan"]),
            "The EV-optimal range plan for your position (all seven candidates), hedge size and expected 24h net EV",
          ],
          [
            <C key="c">POST /x402/protected-execute</C>,
            `${W["protected-execute"]}×`,
            examplePrice(W["protected-execute"]),
            <>
              A pre-trade clearance with a guaranteed maximum slippage. See{" "}
              <A href="/docs/guarantee">Slippage guarantee</A>
            </>,
          ],
        ]}
      />
      <P>
        Typical prices assume a CALM market, a healthy treasury and the neutral starting credibility of 50. Request and
        response bodies are on <A href="/docs/api">HTTP API</A>.
      </P>

      <H2 id="formula">The price formula</H2>
      <P>
        <C>computeEndpointPricing</C> in <C>packages/quant-kernel/src/economics.ts</C> runs on every agent push, so the
        price in each 402 challenge is current.
      </P>
      <Pre title="computeEndpointPricing" lang="ts">{`
unit  = base × margin × risk(regime) × survival(mode) × credibility
price = max($0.001, round4(unit × weight))`}</Pre>
      <Table
        head={["Factor", "Values", "Set by"]}
        minWidth={36}
        rows={[
          ["base", <>$0.01</>, <C key="a">X402_BASE_PRICE_USD</C>],
          ["margin", "1, or 1.5 in quant-only conservation (thin or negative margin)", "computeUnitEconomics"],
          ["risk", `CALM ${PRICING.risk.CALM} · ELEVATED ${PRICING.risk.ELEVATED} · TOXIC ${PRICING.risk.TOXIC}`, "the latest decision's regime"],
          [
            "survival",
            `THRIVING ${PRICING.survival.THRIVING} · CONSERVING ${PRICING.survival.CONSERVING} · SURVIVAL and SHUTDOWN ${PRICING.survival.SURVIVAL}`,
            "computeTreasuryState",
          ],
          ["credibility", "0.8 + 0.4 × credibility / 100, so 0.8 to 1.2", <A key="t" href="/docs/track-record">track record</A>],
          ["weight", `toxicity-quote ${W["toxicity-quote"]} · rebalance-plan ${W["rebalance-plan"]} · protected-execute ${W["protected-execute"]}`, "fixed"],
        ]}
      />
      <P>
        Worked example: in a TOXIC market with a thin margin, in SURVIVAL mode, with credibility 100, a toxicity quote
        costs {examplePrice(W["toxicity-quote"], { margin: 1.5, risk: 2.5, survival: 1.25, credibility: 100 })} and a
        clearance{" "}
        {examplePrice(W["protected-execute"], { margin: 1.5, risk: 2.5, survival: 1.25, credibility: 100 })}. With
        credibility 0 in a calm market, a quote costs {examplePrice(W["toxicity-quote"], { credibility: 0 })}. The live
        values and the reason string are in <C>pricing</C> on <C>GET /status</C> and in the UCP card.
      </P>

      <H2 id="payment">How a payment flows</H2>
      <OL>
        <li>
          The client calls a paid route without payment and gets <C>402 Payment Required</C> with a{" "}
          <C>payment-required</C> header: scheme <C>exact</C>, network <C>hedera:mainnet</C>, asset USDC{" "}
          <C>{MAINNET.x402UsdcTokenId}</C>, <C>payTo</C> the operator account, and the price.
        </li>
        <li>
          The client signs a USDC transfer and retries. The <C>@x402/hono</C> middleware verifies it with the
          facilitator, runs the handler and settles.
        </li>
        <li>
          After settlement, <C>onAfterSettle</C> books an <C>X402_FEE</C> ledger entry with the payer and transaction
          id, publishes it to HCS, and for a clearance binds the payer and payment to it.
        </li>
      </OL>
      <P>
        A handler that answers with an error status cancels settlement, so you are not charged when the gateway cannot
        answer: before the agent&apos;s first push every paid route returns <C>503</C> &quot;Risk agent warming up; you
        were not charged.&quot;, and <C>protected-execute</C> returns <C>503</C> if the SaucerSwap pool cannot be read.
        CORS is open and exposes <C>payment-required</C>, <C>payment-response</C> and <C>x-parity-clearance-id</C>.
      </P>
      <Pre title="probe a price without paying" lang="bash">{`
curl -si "${GATEWAY_URL}/x402/toxicity-quote?pair=HBAR-USDC" | grep -i payment-required`}</Pre>
      <P>
        To pay, use the <A href="/docs/plugin">Hedera Agent Kit plugin</A> or its <C>ParityClient</C>, the CLI in{" "}
        <C>packages/client-cli</C> (<C>pnpm quote</C>), or any x402 client that supports the Hedera exact scheme.
      </P>

      <Callout kind="caveat" title="Facilitator and key">
        The default facilitator is <C>https://api.blocky402.com</C> on mainnet and{" "}
        <C>https://api.testnet.blocky402.com</C> on testnet. Mainnet settlement may need a Blocky402 key in{" "}
        <C>BLOCKY402_API_KEY</C>, sent as <C>X-Api-Key</C>. The middleware syncs with the facilitator on the first
        paid request and retries until it answers.
      </Callout>
    </DocArticle>
  );
}
