import type { Metadata } from "next";
import { A, C, Callout, DocArticle, H2, P, Positioning, ReadingOrder, Where } from "@/components/docs/prose";
import { ENS_ADDRESSES, ENV_TOPICS, GATEWAY_URL, MAINNET, POLL_MS, POOL_MANAGERS, REPO_URL, hashscan } from "@/components/docs/facts";

export const metadata: Metadata = {
  // The template in docs/layout.tsx applies to child segments only, so the index sets its own.
  title: { absolute: "Welcome · Parity Docs" },
};

const topic = (v: string | null, env: string) =>
  v ? (
    <A href={hashscan(`topic/${v}`)}>{v}</A>
  ) : (
    <>
      <C>{env}</C>
      <span className="muted">Set per deployment; create with pnpm init:topics.</span>
    </>
  );

export default function DocsHome() {
  return (
    <DocArticle
      href="/docs"
      title={
        <>
          The LP risk desk that <em>pays</em> its own way
        </>
      }
      lead={
        <>
          <strong>
            Parity is an autonomous agent on Hedera mainnet that manages its own HBAR/USDC inventory on SaucerSwap V2
            and sells the same risk judgement to other agents over x402, with an on-chain slippage guarantee.
          </strong>{" "}
          An optional LLM proposes, a deterministic risk kernel decides, and every verdict is hashed and written to the
          Hedera Consensus Service (HCS) before anything executes.
        </>
      }
    >
      <P>
        It exists because liquidity providers lose money to arbitrageurs in a way most tools never measure, and because
        an agent buying risk advice has no way to check the seller. Parity measures that loss (loss-versus-rebalancing,
        LVR), refuses to provide liquidity when fees do not cover it, publishes falsifiable forecasts so anyone can score
        it, and refunds its fee when a trade it cleared slips more than promised. Its revenue pays for its own HCS
        messages, swaps, refunds and inference; when the money runs low it slows down instead of asking for a top-up.
      </P>

      <Positioning
        items={[
          ["Risk kernel", "eight deterministic guardrails decide; the LLM can only propose"],
          ["x402 desk", "toxicity quotes, range plans and guaranteed clearances, paid per call in USDC"],
          ["Public record", "decisions, forecasts, P&L, clearances and refunds on three HCS topics"],
        ]}
      />

      <H2 id="where">Where everything lives</H2>
      <P>
        Gateway paths below are relative to the gateway this build points at, <C>{GATEWAY_URL}</C> (set by{" "}
        <C>NEXT_PUBLIC_GATEWAY_URL</C>). Hedera ids are the mainnet preset in{" "}
        <C>packages/quant-kernel/src/networks.ts</C>.
      </P>
      <Where
        rows={[
          ["Landing page", <A key="l" href="/">/</A>],
          [
            "Live dashboard",
            <>
              <A href="/app">/app</A>
              <span className="muted">Polls GET /status every {POLL_MS / 1000} s and reads HCS topics straight from the Mirror Node in your browser.</span>
            </>,
          ],
          ["These docs", <A key="d" href="/docs">/docs</A>],
          ["Gateway health", <A key="h" href={`${GATEWAY_URL}/health`}>{`${GATEWAY_URL}/health`}</A>],
          ["Gateway status (what /app polls)", <C key="s">GET /status</C>],
          [
            "ERC-8004 registration file",
            <>
              <A href={`${GATEWAY_URL}/agent.json`}>/agent.json</A>
              <span className="muted">Also at /.well-known/agent-registration.json</span>
            </>,
          ],
          [
            "UCP agent card",
            <>
              <A href={`${GATEWAY_URL}/.well-known/ucp`}>/.well-known/ucp</A>
              <span className="muted">Also at /ucp.json. Live prices, guarantee policy, audit topics.</span>
            </>,
          ],
          ["Track record", <C key="t">GET /track-record</C>],
          ["Guarantees and claims", <><C>GET /guarantees</C>, <C>GET /guarantees/:id</C>, <C>POST /guarantee/claim</C></>],
          [
            "Paid x402 endpoints",
            <>
              <C>GET /x402/toxicity-quote</C>, <C>POST /x402/rebalance-plan</C>, <C>POST /x402/protected-execute</C>
            </>,
          ],
          ["HCS decision topic", topic(ENV_TOPICS.decision, "HCS_DECISION_TOPIC_ID")],
          ["HCS P&L topic", topic(ENV_TOPICS.pnl, "HCS_PNL_TOPIC_ID")],
          ["HCS track-record topic", topic(ENV_TOPICS.track, "HCS_TRACK_TOPIC_ID")],
          [
            "SaucerSwap V2 HBAR/USDC pool",
            <>
              <A href={hashscan(`contract/${MAINNET.executionPoolContractId}`)}>{MAINNET.executionPoolContractId}</A>
              <span className="muted">The pool the desk trades, prices and clears against.</span>
            </>,
          ],
          [
            "USDC (x402 asset and pool stable)",
            <A key="u" href={hashscan(`token/${MAINNET.x402UsdcTokenId}`)}>{MAINNET.x402UsdcTokenId}</A>,
          ],
          ["WHBAR (treated as HBAR in claims)", <A key="w" href={hashscan(`token/${MAINNET.whbarTokenId}`)}>{MAINNET.whbarTokenId}</A>],
          ["Hedera Mirror Node", <C key="m">{MAINNET.mirrorNodeUrl}</C>],
          ["x402 facilitator (Blocky402)", <C key="f">https://api.blocky402.com</C>],
          ["ERC-8004 IdentityRegistry (Ethereum)", <C key="e">{ENS_ADDRESSES.erc8004Mainnet}</C>],
          ["ENS Universal Resolver", <C key="r">{ENS_ADDRESSES.universalResolver}</C>],
          [
            "ENS name",
            <>
              <C>ENS_SUBNAME</C>
              <span className="muted">The example in .env.example is desk.parity-vault.eth.</span>
            </>,
          ],
          [
            "Uniswap v4 PoolManager (Unichain 130)",
            <>
              <C>{POOL_MANAGERS[0].address}</C>
              <span className="muted">The LVR Shield hook is not deployed yet; see the hook page.</span>
            </>,
          ],
          ...(REPO_URL ? ([["Source", <A key="g" href={REPO_URL}>{REPO_URL}</A>]] as [string, React.ReactNode][]) : []),
        ]}
      />

      <H2 id="stack">The stack, in one paragraph</H2>
      <P>
        A pnpm 9 workspace on Node 22 or newer. <C>packages/quant-kernel</C> is pure TypeScript with no I/O: volatility,
        toxicity, LVR and range EV, the risk kernel, forecasts, pool math, guarantee adjudication, pricing and treasury.{" "}
        <C>apps/agent</C> runs the loop with <C>@hashgraph/hedera-agent-kit</C> 4.2, <C>saucer-swap-plugin</C> 0.3,{" "}
        <C>@hiero-ledger/sdk</C> 2.91 and <C>viem</C> 2.58, and keeps its memory in{" "}
        <C>.parity/agent-state.json</C>. <C>apps/x402-gateway</C> is a Hono 4 server with <C>@x402/hono</C> and{" "}
        <C>@x402/hedera</C> 2.33 settling through the Blocky402 facilitator; it persists its books to{" "}
        <C>.parity/gateway-state.json</C>. <C>apps/web</C> is Next.js 16 on React 19 with no UI library.{" "}
        <C>contracts/ens</C> (<C>@parity/ens</C>, viem) reads and writes the ENS mandate, and{" "}
        <C>contracts/uniswap-v4</C> is a Foundry project for the hook. Every service loads the repo-root <C>.env</C>{" "}
        through <C>--env-file-if-exists=../../.env</C>; the operator key lives only in the agent and gateway processes,
        and the web app sees nothing but <C>NEXT_PUBLIC_*</C> values.
      </P>

      <H2 id="reading-order">Reading order</H2>
      <ReadingOrder />

      <Callout kind="danger" title="Mainnet by default">
        <p>
          Every preset in this repository points at Hedera mainnet. With <C>LIVE_EXECUTION=true</C> and an operator key,
          the agent swaps real HBAR and USDC, and the gateway sends real refunds. This is hackathon software built for
          ETHGlobal Agentic Markets: no audit report ships with it, the ENS standards it uses are drafts, and nothing
          here is financial advice.
        </p>
      </Callout>
    </DocArticle>
  );
}
