import type { Metadata } from "next";
import type { ReactNode } from "react";
import { A, C, Callout, DocArticle, H2, H3, OL, P, Pre, Table } from "@/components/docs/prose";
import { MAINNET, TESTNET } from "@/components/docs/facts";

export const metadata: Metadata = { title: "Self-hosting" };

type Row = [string, ReactNode, ReactNode];

function EnvTable({ caption, rows }: { caption: string; rows: Row[] }) {
  return (
    <Table
      caption={caption}
      head={["Variable", "Default", "What it does"]}
      minWidth={42}
      rows={rows.map(([v, d, w]) => [<C key={v}>{v}</C>, d, w])}
    />
  );
}

const none = <span className="muted">unset</span>;

export default function SelfHosting() {
  return (
    <DocArticle
      href="/docs/self-hosting"
      title={
        <>
          Run your own <em>desk</em>
        </>
      }
      lead={
        <>
          <strong>
            Copy <C>.env.example</C> to <C>.env</C> at the repo root, install with pnpm, create three HCS topics, set up
            the ENS name, then run the gateway, the agent and the web app.
          </strong>{" "}
          Without keys the agent still runs read-only on live mainnet data, which is the safest way to start.
        </>
      }
    >
      <H2 id="requirements">Requirements</H2>
      <P>
        Node 22 or newer, pnpm 9 (the workspace pins <C>pnpm@9.15.9</C>), and Foundry if you want to build or deploy the
        Uniswap hook.
      </P>

      <H2 id="commands">Commands</H2>
      <Pre title="from the repo root" lang="bash">{`
cp .env.example .env          # the agent, gateway and scripts load the root .env
pnpm install
pnpm build && pnpm test       # 20 kernel + 16 agent + 5 gateway + 29 plugin + 17 ENS tests
pnpm test:contracts           # 15 Foundry tests for the v4 hook

pnpm init:topics              # prints HCS_*_TOPIC_ID and NEXT_PUBLIC_HCS_*_TOPIC_ID lines

pnpm dev:gateway              # :4020  x402 seller, discovery, guarantees
pnpm dev:agent                # the autonomous loop
pnpm dev:web                  # :3000  landing page, /app and /docs

pnpm agent:once               # one cycle, then exit
pnpm quote                    # paid toxicity quote from the CLI
pnpm demo:buyer               # the counterparty buyer agent`}</Pre>

      <H2 id="steps">Going live on mainnet</H2>
      <OL>
        <li>
          <strong>Hedera account.</strong> Create a mainnet account for the agent, fund it with a little HBAR and USDC{" "}
          <C>{MAINNET.x402UsdcTokenId}</C> (associate the token), and set <C>HEDERA_OPERATOR_ID</C> and{" "}
          <C>HEDERA_OPERATOR_KEY</C>.
        </li>
        <li>
          <strong>HCS topics.</strong> Run <C>pnpm init:topics</C> and paste the printed ids into <C>.env</C>.
        </li>
        <li>
          <strong>ENS.</strong> Register the parent name, then run <C>ens:setup</C>, <C>ens:register-erc8004</C> (put{" "}
          <C>ERC8004_AGENT_ID</C> in <C>.env</C>), <C>ens:publish</C> and <C>ens:delegate grant</C>. See{" "}
          <A href="/docs/ens">ENS identity and mandate</A>.
        </li>
        <li>
          <strong>SaucerSwap.</strong> Set <C>SAUCERSWAP_API_KEY</C>. Leave <C>LIVE_EXECUTION=false</C> for a dry run
          first.
        </li>
        <li>
          <strong>x402.</strong> The defaults point at the Blocky402 mainnet facilitator; set <C>BLOCKY402_API_KEY</C>{" "}
          if it asks for one, and set <C>INTERNAL_SYNC_SECRET</C>.
        </li>
        <li>
          <strong>Uniswap hook (optional).</strong> Deploy it (see <A href="/docs/uniswap-hook">Uniswap v4 LVR Shield</A>
          ), then set <C>UNISWAP_V4_HOOK_ADDRESS</C> and <C>HOOK_ORACLE_PRIVATE_KEY</C>.
        </li>
      </OL>

      <H2 id="env">Environment variables</H2>
      <P>
        Defaults are the values in code when the variable is unset, which sometimes differ from{" "}
        <C>.env.example</C>.
      </P>

      <EnvTable
        caption="Hedera and HCS"
        rows={[
          ["HEDERA_NETWORK", "mainnet", "The network the agent trades and publishes on. Any value containing testnet selects testnet"],
          ["HEDERA_OPERATOR_ID", none, "The desk's account. Unset: the agent is read-only (no HCS, no swaps, no balances, so no treasury) and the gateway pays to 0.0.0 with HCS off"],
          ["HEDERA_OPERATOR_KEY", none, "Its key: ECDSA hex (with or without 0x) or DER"],
          ["HEDERA_MIRROR_URL", <C key="m">{MAINNET.mirrorNodeUrl}</C>, "Mirror Node for the agent's balance and fee reads"],
          ["SIGNAL_NETWORK", "mainnet", "Where market signals come from. Keep mainnet even when trading on testnet"],
          ["HCS_DECISION_TOPIC_ID", none, "Decision, execution, mode and agent-card messages. Unset: not published"],
          ["HCS_PNL_TOPIC_ID", none, "Ledger, clearance and refund messages"],
          ["HCS_TRACK_TOPIC_ID", "the decision topic", "Predictions and scores"],
        ]}
      />
      <EnvTable
        caption="Agent and execution"
        rows={[
          ["LIVE_EXECUTION", "false", "Only true broadcasts swaps; otherwise every trade is a dry run"],
          ["SAUCERSWAP_API_KEY", none, "Needed by saucer-swap-plugin; without it live swaps are blocked"],
          ["MAX_TRADE_USD", "5", "Hard per-trade cap on top of the ENS mandate"],
          ["MIN_TRADE_USD", "0.5", "Smaller rebalances are skipped as dust"],
          ["HBAR_FEE_RESERVE", "5", "HBAR never sold, kept for fees"],
          ["POLL_INTERVAL_MS", "60000", "Cycle length, times the survival cadence. The gateway also uses it to judge agentOnline"],
          ["SHUTDOWN_FLOOR_USD", "1", "Below this treasury value the agent stops spending"],
          ["PREDICTION_INTERVAL_MS", "900000", "One forecast every 15 minutes"],
          ["PREDICTION_HORIZON_MS", "3600000", "Each forecast is scored after one hour"],
          ["GAS_FLUSH_INTERVAL_MS", "600000", "How often the agent books its batched HCS fees"],
          ["PARITY_POOL_ID", "saucerswap-hbar-usdc-v2", "Pool id checked against the mandate's allowlist"],
          ["INITIAL_RANGE_HALF_WIDTH_TICKS", "480", "Starting target range before the agent picks one"],
          ["AGENT_STATE_FILE", ".parity/agent-state.json", "Agent memory: ledger, forecasts, executions, range"],
          ["OPENAI_API_KEY", none, "Turns on the LLM strategist. Unset: quant-only"],
          ["OPENAI_BASE_URL", "https://api.openai.com/v1", "Any OpenAI-compatible endpoint"],
          ["OPENAI_MODEL", "gpt-4o-mini", "Model name"],
          ["LLM_CALL_COST_USD", "0.0025", "Booked per call as an off-chain cost"],
        ]}
      />
      <EnvTable
        caption="x402 gateway"
        rows={[
          ["X402_NETWORK", "hedera:mainnet", "Payment network and the preset for pool and USDC ids"],
          ["BLOCKY402_FACILITATOR_URL", "https://api.blocky402.com", "Facilitator (testnet default https://api.testnet.blocky402.com)"],
          ["BLOCKY402_API_KEY", none, "Sent as X-Api-Key on verify, settle and supported"],
          ["X402_GATEWAY_PORT", "4020", "Listen port"],
          ["X402_GATEWAY_URL", "http://localhost:4020", "Where the agent pushes, and the public base URL in the agent cards"],
          ["X402_BASE_PRICE_USD", "0.01", "Base of the price formula"],
          ["INTERNAL_SYNC_SECRET", none, "Shared secret for /internal/snapshot. Unset: only loopback callers can push"],
          ["BUILDER_ACCOUNT_IDS", none, "Comma-separated accounts excluded from revenue, on top of the operator"],
          ["CLEARANCE_TTL_MS", "120000", "How long a clearance can be executed and claimed"],
          ["CLEARANCE_MAX_NOTIONAL_USD", "1000", "Largest trade the guarantee covers"],
          ["GATEWAY_STATE_FILE", ".parity/gateway-state.json", "Persisted books"],
        ]}
      />
      <EnvTable
        caption="ENS and ERC-8004"
        rows={[
          ["ENS_CHAIN", "mainnet", "mainnet or sepolia"],
          ["ENS_RPC_URL", "https://ethereum-rpc.publicnode.com", "Ethereum RPC (Sepolia default https://ethereum-sepolia-rpc.publicnode.com)"],
          ["ENS_SUBNAME", none, "The agent's ENS name (ENS_NAME also works). Unset: mandate unavailable"],
          ["ENS_MANDATE_READ_MODE", "live", "fallback gives an always-active local mandate, for development only"],
          ["ENS_MANDATE_MAX_STALENESS_MS", "300000", "How long a cached read survives an RPC outage"],
          ["ENS_REQUIRE_EAC_DELEGATION", "false", "true also requires ENS_AGENT_ADDRESS to hold the parity.* delegation"],
          ["ENS_OWNER_PRIVATE_KEY", none, "Owner key for the setup and publish scripts"],
          ["ENS_AGENT_PRIVATE_KEY", none, "Agent key: signs its ENSIP-28 consent and --as-agent pauses"],
          ["HEDERA_EVM_PRIVATE_KEY", none, "ECDSA key so the Hedera account can be listed under ENSIP-28"],
          ["ENS_HEDERA_NETWORK", "hedera:mainnet", "Hedera chain used in ENSIP-11/28/31 records"],
          ["ERC8004_CHAIN_ID", "1", "Registry chain; 296 for Hedera testnet, 11155111 for Sepolia"],
          ["ERC8004_REGISTRY_ADDRESS", "per chain", "Override the IdentityRegistry address"],
          ["ERC8004_AGENT_ID", none, "Required. Without it the ENSIP-25 check fails and the desk stays paused"],
          ["ERC8004_AGENT_URI", "${X402_GATEWAY_URL}/agent.json", "Registered agent URI"],
          ["ERC8004_PRIVATE_KEY", "ENS_OWNER_PRIVATE_KEY", "Signs the registration"],
          ["PARITY_MAX_NOTIONAL_USD", "1000 (.env.example: 20)", "Published to parity.maxNotionalUsd"],
          ["PARITY_MAX_SLIPPAGE_BPS", "60", "Published to parity.maxSlippageBps"],
          ["PARITY_MAX_LTV_BPS", "6500", "Published to parity.maxLtvBps"],
          ["PARITY_MIN_REBALANCE_EV_USD", "0.01", "Published to parity.minRebalanceEvUsd"],
          ["PARITY_ALLOWED_POOLS", "saucerswap-hbar-usdc-v2", "Published to parity.allowedPools"],
          ["PARITY_PAYMENT_HTS_TOKEN_IDS", MAINNET.x402UsdcTokenId, "Tokens in the ENSIP-31 payment preference"],
          ["PARITY_WEB_URL, PARITY_MCP_URL, PARITY_A2A_URL", none, "Optional ENSIP-26 endpoints, also listed in /agent.json"],
        ]}
      />
      <EnvTable
        caption="Uniswap v4 hook publisher"
        rows={[
          ["UNISWAP_V4_HOOK_ADDRESS", none, "The deployed hook. Unset: the publisher is disabled"],
          ["HOOK_ORACLE_PRIVATE_KEY", none, "The hook's guardianOracle (or owner) key"],
          ["HOOK_CHAIN_ID", "130", "Unichain; also 1, 1301, 11155111"],
          ["HOOK_RPC_URL", "viem default", "Needed only for other chains"],
          ["HOOK_MIN_SCORE_DELTA", "5", "Smallest score move worth a transaction"],
          ["HOOK_HEARTBEAT_MS", "600000", "Rewrite at least this often; must beat the hook's staleness window"],
        ]}
      />
      <EnvTable
        caption="Buyers and the web app"
        rows={[
          ["BUYER_ACCOUNT_ID, BUYER_PRIVATE_KEY", none, "The plugin's buyer demo account"],
          ["PARITY_GATEWAY_URL", none, "Gateway the buyer demo calls (.env.example: http://localhost:4020)"],
          ["X402_BUYER_ACCOUNT_ID, X402_BUYER_PRIVATE_KEY", "the operator account", "The pnpm quote CLI's payer"],
          ["NEXT_PUBLIC_GATEWAY_URL", "http://localhost:4020", "Gateway the web app reads"],
          ["NEXT_PUBLIC_MIRROR_URL", "public mainnet mirror", "Mirror Node for browser-side HCS reads when /status does not name one"],
          ["NEXT_PUBLIC_HCS_DECISION_TOPIC_ID (and _PNL_, _TRACK_)", none, "Topic ids to use when /status has none"],
          ["NEXT_PUBLIC_SITE_URL", "http://localhost:3000", "Base URL for metadata"],
          ["NEXT_PUBLIC_REPO_URL", none, "Shows a GitHub link in the docs top bar"],
        ]}
      />

      <H2 id="testnet">Mainnet and testnet</H2>
      <P>
        Everything defaults to mainnet. To run against testnet, set <C>HEDERA_NETWORK=testnet</C>,{" "}
        <C>X402_NETWORK=hedera:testnet</C> and <C>ENS_HEDERA_NETWORK=hedera:testnet</C>. The facilitator only defaults
        to <C>https://api.testnet.blocky402.com</C> when <C>BLOCKY402_FACILITATOR_URL</C> is unset, and{" "}
        <C>.env.example</C> sets it to the mainnet URL, so change that line too. Keep <C>SIGNAL_NETWORK=mainnet</C>:
        signals should come from a liquid venue even when the desk trades on testnet.
      </P>
      <Table
        head={["Preset", "Mainnet", "Testnet"]}
        minWidth={30}
        rows={[
          ["SaucerSwap V2 HBAR/USD pool", <C key="a">{MAINNET.executionPoolContractId}</C>, <C key="a2">{TESTNET.executionPoolContractId}</C>],
          ["Pool USD token", <C key="b">{MAINNET.poolUsdTokenId}</C>, <C key="b2">{TESTNET.poolUsdTokenId}</C>],
          ["x402 USDC", <C key="c">{MAINNET.x402UsdcTokenId}</C>, <C key="c2">{TESTNET.x402UsdcTokenId}</C>],
          ["WHBAR", <C key="d">{MAINNET.whbarTokenId}</C>, <C key="d2">{TESTNET.whbarTokenId}</C>],
          ["Mirror Node", <C key="e">{MAINNET.mirrorNodeUrl}</C>, <C key="e2">{TESTNET.mirrorNodeUrl}</C>],
          ["SaucerSwap API", <C key="f">{MAINNET.saucerSwapApi}</C>, <C key="f2">{TESTNET.saucerSwapApi}</C>],
        ]}
      />

      <H2 id="bite">Things that will bite you</H2>
      <H3>The desk stays paused</H3>
      <P>
        The ENS read fails closed. Without <C>ERC8004_AGENT_ID</C> and a matching ENSIP-25 record, every cycle ends in{" "}
        <C>PAUSE_ON_MANDATE</C>, every clearance is refused and the hook is paused. That is by design. For local work
        only, set <C>ENS_MANDATE_READ_MODE=fallback</C>; <C>ensSource</C> then reads <C>local-fallback</C>.
      </P>
      <H3>Paid routes fail before the facilitator answers</H3>
      <P>
        The x402 middleware syncs with the facilitator on the first paid request and retries until it answers. If the
        facilitator is unreachable, paid routes fail until it is back. Turning the sync off is not a workaround: the
        server then has no supported payment kinds and answers 500.
      </P>
      <H3>Mainnet settlement needs a Blocky402 key</H3>
      <P>
        The mainnet facilitator may require an <C>X-Api-Key</C> of the form <C>b402_</C> plus 64 hex characters to
        settle. Set <C>BLOCKY402_API_KEY</C>.
      </P>
      <H3>Swaps are blocked without SAUCERSWAP_API_KEY</H3>
      <P>
        The SaucerSwap plugin needs it to resolve tokens. With <C>LIVE_EXECUTION=true</C> and no key, each approved
        trade is recorded as <C>blocked</C>.
      </P>
      <H3>Nothing trades until you say so</H3>
      <P>
        <C>LIVE_EXECUTION</C> defaults to false: approved trades are recorded as dry runs (&quot;Prepared SELL_HBAR
        ...&quot;) with the modelled cost, and nothing is broadcast.
      </P>
      <H3>Paid routes answer 503 at first</H3>
      <P>
        Until the agent pushes its first snapshot the gateway is in <C>bootstrap</C> and refuses paid calls without
        charging. Start the agent, or check <C>/health</C> for <C>agentOnline</C>.
      </P>
      <H3>The web app does not read the root .env</H3>
      <P>
        Next.js loads env files from <C>apps/web</C>, not from the repo root, so <C>NEXT_PUBLIC_*</C> values in the root{" "}
        <C>.env</C> do not reach the browser. Put them in <C>apps/web/.env.local</C> or export them before{" "}
        <C>pnpm dev:web</C>.
      </P>
      <H3>Your own payments do not count</H3>
      <P>
        The operator account and <C>BUILDER_ACCOUNT_IDS</C> are excluded from revenue. The <C>pnpm quote</C> CLI falls
        back to the operator account as payer, so use <C>X402_BUYER_*</C> or <C>BUYER_*</C> keys from another account
        to test real revenue. The CLI also defaults <C>X402_NETWORK</C> to testnet when it is unset.
      </P>

      <H2 id="map">Repository map</H2>
      <Table
        head={["Path", "What is there"]}
        minWidth={32}
        rows={[
          [<C key="a">packages/quant-kernel</C>, "Pure math: volatility, toxicity, LVR, risk kernel, forecasts, pool math, guarantee, pricing, treasury"],
          [<C key="b">apps/agent</C>, "The loop (index.ts), feeds, strategist, executor, hook publisher, init:topics script"],
          [<C key="c">apps/x402-gateway</C>, "Hono server (app.ts), clearances, state store, HCS publisher, Mirror Node fetchers"],
          [<C key="d">apps/web</C>, "Next.js: landing page, /app dashboard, /docs"],
          [<C key="e">packages/parity-plugin</C>, "Hedera Agent Kit plugin, ParityClient, buyer-agent demo"],
          [<C key="f">packages/client-cli</C>, "Minimal x402 buyer CLI (pnpm quote)"],
          [<C key="g">contracts/ens</C>, "ENS mandate reader, profile publishing, delegation, fleet, ERC-8004 registration"],
          [<C key="h">contracts/uniswap-v4</C>, "ParityLvrShieldHook, deploy and seed scripts, Foundry tests"],
          [<C key="i">docs/</C>, "API.md and ENS.md"],
        ]}
      />

      <Callout kind="danger" title="Keys">
        <C>.env.example</C> holds placeholders only. Keep real keys in the root <C>.env</C>, which is for the agent,
        gateway and scripts; never put an operator or owner key in a <C>NEXT_PUBLIC_</C> variable, since those are
        shipped to every browser.
      </Callout>
    </DocArticle>
  );
}
