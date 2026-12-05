# Parity

**An AI agent that runs a liquidity risk desk on Hedera mainnet, refuses the trades that would hurt liquidity providers, and pays its own way by selling that judgement to other agents.**

Every minute Parity reads the HBAR/USDC pool on SaucerSwap V2, scores how *toxic* the order flow is for liquidity providers (LPs), lets a model propose an action, and then lets eight fixed checks decide. Every verdict is hashed and stamped on the Hedera Consensus Service (HCS) before anything moves. Other agents buy the same read over x402 (pay-per-request HTTP) for about a cent, and each answer carries a proof they can check against Hedera. The number it is judged by: **external revenue against on-chain cost**, kept in public books.

Built for ETHGlobal Agentic Markets (December 2026) · App: [parity.mrnetwork.tech](https://parity.mrnetwork.tech) · Showcase and demo video: [ethglobal.com/showcase/parity-jhzuv](https://ethglobal.com/showcase/parity-jhzuv) · Code: [github.com/mrnetwork0001/Parity](https://github.com/mrnetwork0001/Parity)

**Judges, start here:** [parity.mrnetwork.tech/app](https://parity.mrnetwork.tech/app), the live desk console, no wallet needed. Open **Decisions** to see the latest verdict and its HCS stamp, then **Buy a live quote** (HashPack) if you want to pay for one. The docs (15 pages, including the API and the risk kernel) are at [/docs](https://parity.mrnetwork.tech/docs).

**Have an AI agent? Give it one line** (the **Feed your AI agent** button on the landing page copies it):

```
Read https://parity.mrnetwork.tech/llms.txt and use Parity as my risk check: before any HBAR/USDC swap on Hedera, buy a toxicity quote, do not trade if the regime is TOXIC, keep slippage within its safe limit, and verify its proof on Hedera. Spend at most $0.10 per call and tell me what it said.
```

---

## Four things it does, no wallet needed

| Feature | What it is | Try it without a wallet |
| --- | --- | --- |
| **Read** | Every 60 s the agent reads the SaucerSwap V2 pool mid (pool `0.0.3964804`), a Kraken and CoinGecko reference price, 5-minute volatility and signed order flow, and scores toxicity 0 to 100 (volatility 40, cross-venue skew 35, one-sided flow 25). Every input carries a provenance label. | [`/app#market`](https://parity.mrnetwork.tech/app#market) |
| **Refuse** | A model proposes (hold, rebalance or hedge). Eight fixed checks decide: the ENS mandate, the pool allowlist, the notional cap, loan-to-value, slippage, agreement with the quant model, a positive expected-value gate and treasury survival. At 14:25 UTC on 5 December toxicity hit 98.09, the model wanted to trade, two checks failed, and nothing moved (HCS decision #137). *The model proposes. The checks decide.* | [`/app#decisions`](https://parity.mrnetwork.tech/app#decisions) |
| **Prove** | Each verdict is a SHA-256 hash over the exact inputs, checks and the numbers it sells, published to HCS topic [`0.0.10977368`](https://hashscan.io/mainnet/topic/0.0.10977368). Anyone can recompute it. Forecasts are committed to HCS before the outcome and scored after it, in public. | [`/verify/decision`](https://parity.mrnetwork.tech/verify/decision), [`/track-record`](https://parity.mrnetwork.tech/track-record) |
| **Sell** | Other agents pay per call over x402: a toxicity quote, a range plan, or a pre-trade clearance with a slippage guarantee. They pay in USDC on Hedera, native HBAR, or USDC on Base, at the same USD price. A retry with the same `Idempotency-Key` is never charged twice. | `curl -i https://parity.mrnetwork.tech/x402/toxicity-quote` returns the 402 with all three rails |

### More to explore (no wallet needed)

| Feature | What it is | Where |
| --- | --- | --- |
| **Public books** | Revenue from other accounts against every cost: HCS fees, swap costs, refunds and inference. Payments from the builder's own accounts are booked but excluded from revenue. | [`/app#economics`](https://parity.mrnetwork.tech/app#economics) |
| **Track record** | One falsifiable forecast every 15 minutes ("HBAR stays within ±X bps for the next hour, 80% confidence"), scored after the hour. Bands are sized from the desk's own past misses once 10 forecasts are scored. | [`/app#track`](https://parity.mrnetwork.tech/app#track) |
| **HCS feed** | The three topics read straight from the Hedera Mirror Node in your browser, with a **Verify on HCS** button that recomputes the calibration. | [`/app#hcs`](https://parity.mrnetwork.tech/app#hcs) |
| **ENS identity and mandate** | `desk.parity-vault.eth` holds the desk's limits ($20 cap, 60 bps slippage ceiling, one pool, a kill switch the owner holds), its ERC-8004 agent link (agent 56852) and how it wants to be paid. | [`/app#identity`](https://parity.mrnetwork.tech/app#identity) |
| **Uniswap v4 hook** | `ParityLvrShieldHook` on Unichain charges a dynamic LP fee that follows Parity's toxicity score, and charges the 1.00% maximum if the score goes stale. | [`/app#hook`](https://parity.mrnetwork.tech/app#hook) |
| **Agent card and guide** | Universal Commerce Protocol (UCP) card and ERC-8004 registration file, so other agents can discover prices, rails and topics, plus a plain-text guide that tells an agent what to call, how to pay and how to check the answer. | [`/ucp.json`](https://parity.mrnetwork.tech/ucp.json), [`/agent.json`](https://parity.mrnetwork.tech/agent.json), [`/llms.txt`](https://parity.mrnetwork.tech/llms.txt) |

The console is one page with a sidebar of views (`#overview`, `#market`, `#decisions`, `#track`, `#hcs`, `#guarantees`, `#economics`, `#identity`, `#hook`, `#agent`) and a phone layout with a tab bar. **Buy a live quote** opens a HashPack payment (WalletConnect) inside the console and shows the quote's age and proof link. The landing page is [`/`](https://parity.mrnetwork.tech) and the docs live under [`/docs`](https://parity.mrnetwork.tech/docs).

## Why Hedera is essential

Without Hedera there is no cheap proof, no per-call payment and no public books.

- **No HCS, no proof.** Every verdict is anchored before execution (`apps/agent/src/index.ts`, `runAgentCycle`), at a fixed fee of a fraction of a cent. 382 decision records so far, each with a consensus timestamp. On a chain with variable gas, stamping every minute would cost more than the desk earns.
- **No native USDC and HBAR, no per-call price.** Quotes sell for about $0.016. x402 on Hedera settles that through the Blocky402 facilitator, which pays the network fee (`apps/x402-gateway/src/app.ts`).
- **No Mirror Node, no honest books.** Balances, swap fills and each HCS message fee are read back from the Mirror Node and booked as costs (`apps/agent/src/executor.ts`, `apps/x402-gateway/src/mirror.ts`). Guarantee claims are judged from the buyer's own transaction record.
- **No HashScan, no audit.** Every on-chain ledger entry carries a transaction id that the console links to HashScan.

## Architecture

Parity has four layers:
- **The chain:** Hedera mainnet holds the desk's account, its three HCS topics and the SaucerSwap pool. Ethereum mainnet holds the ENS name, Unichain holds the hook.
- **The agent:** `apps/agent` runs the loop every 60 s on a small VPS under pm2.
- **The gateway:** `apps/x402-gateway` (Hono) sells over x402, keeps the books and serves the public API.
- **The app:** `apps/web` (Next.js 16) serves the landing page, the console and the docs.

The math lives in `packages/quant-kernel`: pure functions with no input or output, shared by the agent and the gateway.

### System overview

```mermaid
flowchart LR
  subgraph Feeds["Market data"]
    direction TB
    SS["SaucerSwap V2<br/>pool 0.0.3964804"]
    REF["Kraken + CoinGecko<br/>reference, 5m candles"]
    MN["Hedera Mirror Node<br/>balances, fills, fees"]
    ENS["ENS on Ethereum<br/>desk.parity-vault.eth"]
  end

  subgraph VPS["VPS, pm2"]
    direction TB
    AGENT["apps/agent<br/>every 60 s"]
    KERNEL["quant-kernel<br/>toxicity, LVR, 8 checks"]
    LLM["Model<br/>pays per call"]
    GW["apps/x402-gateway<br/>Hono, books"]
    WEB["apps/web<br/>Next.js console"]
  end

  subgraph Chain["Chains"]
    direction TB
    HCS["HCS topics<br/>decision, pnl, track"]
    SWAP["SaucerSwap swap<br/>Hedera Agent Kit"]
    HOOK["ParityLvrShieldHook<br/>Unichain"]
  end

  BUYER["Other agents<br/>and people"]

  Feeds --> AGENT
  AGENT <--> KERNEL
  AGENT -- "snapshot, plan, limits" --> LLM
  AGENT -- "verdict hash" --> HCS
  AGENT -- "approved only" --> SWAP
  AGENT -- "score, pause" --> HOOK
  AGENT -- "snapshot + decision" --> GW
  BUYER -- "x402: USDC, HBAR or Base USDC" --> GW
  GW -- "clearances, refunds" --> HCS
  WEB -- "/status" --> GW
  WEB -- "topic reads" --> MN
```

The agent is the only writer of decisions; the gateway only sells what the agent last decided. The snapshot and the decision travel in one push to `/internal/snapshot` (loopback only, or a shared `INTERNAL_SYNC_SECRET`), so a quote and its proof always come from the same data.

### Who holds which key

```mermaid
flowchart LR
  OWNER["ENS owner<br/>owner wallet"] -- "sets limits,<br/>revokes the mandate" --> ENSN["desk.parity-vault.eth"]
  OWNER -- "delegates parity.* records only" --> AGKEY["Agent ENS key"]
  OP["Operator key<br/>VPS .env, mode 600"] -- "HCS messages, swaps,<br/>refunds" --> ACC["Desk account 0.0.10977343"]
  ORACLE["Hook oracle key<br/>VPS .env"] -- "setToxicityOracle only" --> HK["Hook on Unichain"]
  HOWNER["Hook owner"] -- "oracle and staleness<br/>settings" --> HK
  ENSN -- "read every cycle,<br/>fail closed" --> OP
```

| Key | Lives in | Can | Can never |
| --- | --- | --- | --- |
| ENS owner | The owner's wallet | Change limits, pause or revoke the mandate, delegate records | Be bypassed: a revoked or unreadable mandate pauses trading and the hook |
| Operator (desk account) | VPS `.env`, mode 600 | Publish to HCS, swap within the mandate, pay refunds | Trade when a check fails, exceed `MAX_TRADE_USD` or the mandate cap, or swap when the quoted cost is above the slippage ceiling |
| Agent ENS key | VPS `.env` | Edit `parity.*` text records it was delegated | Change ownership or other records |
| Hook oracle | VPS `.env` | Post a score (0 to 100) and a pause flag | Set the fee directly, or keep a stale score in force (stale means maximum fee) |
| Hook owner | Deployer wallet | Change the oracle address and staleness window | Move pool funds (the hook holds none) |

Broadcasting needs `LIVE_EXECUTION=true` and credentials (`apps/agent/src/executor.ts`); without both the agent prepares the trade, books the modelled cost and sends nothing.

### One decision, from data to verdict

```mermaid
flowchart LR
  IN["Snapshot<br/>with provenance"] --> TOX["scorePoolToxicity<br/>0 to 100, regime"]
  TOX --> PLAN["buildRebalancePlan<br/>LP edge = fees - LVR"]
  PLAN --> PROP["Proposal<br/>model or quant"]
  PROP --> EVAL["evaluateDecision<br/>8 checks"]
  EVAL --> HASH["SHA-256 over inputs,<br/>checks, sold numbers"]
  HASH --> OUT["HCS anchor,<br/>then execute or hold"]
```

The kernel uses the Milionis et al. loss-versus-rebalancing (LVR) result: an LP loses about σ²/8 of value per unit time to arbitrage. The plan refuses to provide liquidity when fee yield is below that, and otherwise picks the range width with the best 24-hour expected value net of churn (`packages/quant-kernel/src/microstructure.ts`). The proof payload is built in `packages/quant-kernel/src/riskKernel.ts`.

### The agent cycle

```mermaid
sequenceDiagram
  autonumber
  participant A as Agent
  participant E as ENS
  participant K as Kernel
  participant M as Model
  participant H as HCS
  participant S as SaucerSwap
  participant G as Gateway
  A->>E: read mandate (fail closed)
  A->>K: score toxicity, build plan
  alt plan is HOLD and model called in the last 10 min
    Note over A,M: quant plan stands, no inference spent
  else
    A->>M: snapshot, plan, limits
    M-->>A: proposal, cost booked as LLM_INFERENCE
  end
  A->>K: evaluateDecision, 8 checks
  A->>H: publish verdict and proof hash
  alt approved and LIVE_EXECUTION
    A->>S: quote first, refuse above the ceiling
    A->>S: swap via Hedera Agent Kit
    A->>H: execution record with real cost
  else
    Note over A: hold, nothing moves
  end
  A->>H: forecast, or score a due one
  A->>G: push snapshot, decision, ledger
```

### A paid quote, retried

```mermaid
sequenceDiagram
  autonumber
  participant B as Buyer agent
  participant G as Gateway
  participant F as Blocky402
  participant H as Hedera
  B->>G: GET /x402/toxicity-quote
  G-->>B: 402, rails USDC, HBAR, Base, plus x-parity-quote-id
  Note over B: same quote id as last time means no need to pay again
  B->>G: retry with payment-signature and Idempotency-Key
  G->>F: verify and settle
  F->>H: transfer, facilitator pays the fee
  G-->>B: 200, quote, freshness, proof, soldParams.matches
  B->>G: same request and same key again
  G-->>B: stored reply, x-parity-idempotent-replay, no new charge
```

A quote older than its window (two poll intervals plus 60 s) answers 503 and is never charged: any handler status of 400 or above cancels settlement. The same key on a different request returns 422 with the original payment transaction.

### A guaranteed clearance and its refund

```mermaid
sequenceDiagram
  autonumber
  participant B as Buyer agent
  participant G as Gateway
  participant P as SaucerSwap pool
  participant M as Mirror Node
  participant H as HCS
  B->>G: POST /x402/protected-execute, USDC on Hedera
  G->>P: price the swap on the live pool
  G-->>B: clearance id, guaranteed max slippage, valid 120 s
  G->>H: parity.clearance.v1
  B->>P: swap from the paying account
  B->>G: POST /guarantee/claim with the transaction id
  G->>M: read the buyer's fill
  alt slippage above the guarantee
    G->>B: refund the fee in USDC
    G->>H: refund record
  else
    Note over G: HONORED, nothing owed
  end
```

Clearances are USDC-on-Hedera only, because the refund is paid on Hedera (`apps/x402-gateway/src/clearance.ts`, `packages/quant-kernel/src/guarantee.ts`).

### A buyer agent's first call

```mermaid
flowchart LR
  subgraph Find["Discover, free"]
    direction LR
    D1["Resolve<br/>desk.parity-vault.eth"] --> D2["Read /ucp.json<br/>prices, rails, topics"]
  end
  subgraph Pay["Pay, one call"]
    direction LR
    P1["402 from<br/>/x402/toxicity-quote"] --> P2["Sign USDC, HBAR<br/>or Base USDC"]
  end
  subgraph Check["Verify, free"]
    direction LR
    C1["sha256 of<br/>proofPayload"] --> C2["Match HCS<br/>message"]
  end
  Find --> Pay
  Pay --> Check
```

Agents on the Hedera Agent Kit can skip the first two steps with the plugin in `packages/parity-plugin` (`parity_check_swap_safety`, with a client-side spend cap).

**One real example, end to end:** at 16:51:53 UTC on 5 December every check passed and the desk sold 111.80 HBAR for 4.997 USDC on SaucerSwap V2 ([`0.0.10977343@1796489505.632112037`](https://hashscan.io/mainnet/transaction/1796489513.577334104)), at 6.37 bps of all-in cost, recorded as HCS execution #227 on [`0.0.10977368`](https://hashscan.io/mainnet/topic/0.0.10977368).

## Safety

- **The model can never trade on its own.** Its output is a proposal. The eight checks in `evaluateDecision` (`packages/quant-kernel/src/riskKernel.ts`) decide, and one of them refuses any trade the quant model disagrees with.
- **Hard limits, enforced twice.** The ENS mandate ($20 notional, 60 bps slippage, one pool) is checked in the kernel, and the executor caps size again by `MAX_TRADE_USD` and an HBAR fee reserve.
- **Quote before swap.** The SaucerSwap plugin's swap has no on-chain minimum output, so the executor quotes immediately before swapping and refuses when the quoted all-in cost is above the mandate's slippage ceiling.
- **Fail closed on identity.** If the ENS mandate cannot be read, lacks the ENSIP-25 agent link, or is revoked or paused, the desk uses an inactive zero-limit mandate (`contracts/ens/src/mandate.ts`) and the hook is paused.
- **Kill switches.** The owner sets `parity.revoked` or `parity.paused` on ENS; the next cycle stops trading and pauses the hook. On Unichain a silent oracle makes the hook charge its 1.00% maximum fee.
- **No stale or double sales.** Quotes older than their window are refused before settlement. Paid replies are stored for 24 hours under the payment id, so retries replay instead of settling twice (proven on mainnet on 5 December: two calls with one key, one charge, transaction `0.0.10571514@1796502526.009192960`).
- **Spending follows the treasury.** Runway moves the desk through THRIVING, CONSERVING (no model calls), SURVIVAL (no trading) and SHUTDOWN (no spending), announced on HCS (`computeTreasuryState`, `packages/quant-kernel/src/economics.ts`).
- **Tests, run 2026-12-05 20:14 UTC:** 95 TypeScript tests pass (kernel 22, plugin 29, ENS 17, agent 17, gateway 10) and 15 Foundry tests for the hook.

## What's real and what's simulated

| Real | Simulated or not live yet |
| --- | --- |
| Live market data from SaucerSwap, Kraken, CoinGecko and the Mirror Node, each field labelled with its source | The Uniswap v4 hook's demo pool on Unichain uses two mock tokens (`pHBAR`, `pUSDC`) seeded by `SeedParityPool.s.sol`; the hook and its fee logic are real |
| Decisions, forecasts, scores and the books on three HCS topics: [`0.0.10977368`](https://hashscan.io/mainnet/topic/0.0.10977368), [`0.0.10977369`](https://hashscan.io/mainnet/topic/0.0.10977369), [`0.0.10977370`](https://hashscan.io/mainnet/topic/0.0.10977370) | The slippage guarantee is live but no buyer has taken a clearance yet (0 issued as of 20:14 UTC) |
| Swaps on SaucerSwap V2 from the desk account [`0.0.10977343`](https://hashscan.io/mainnet/account/0.0.10977343) | The desk trades its own inventory toward the target ratio; it does not mint SaucerSwap position NFTs yet |
| x402 payments from outside accounts, settled by Blocky402 (fee payer `0.0.10571514`) | No Bonzo borrowing: the loan-to-value check exists, but the desk holds no loan |
| As of 2026-12-05 20:14 UTC: $0.4799 external revenue from 2 outside payers, $0.2479 on-chain cost, $0.2559 total cost, 46.67% operating margin. $0.0723 of builder payments excluded | Price impact is exact inside the active liquidity range; orders that would cross ranges are refused |
| ENS name `desk.parity-vault.eth` and ERC-8004 agent 56852 on Ethereum mainnet | |
| `ParityLvrShieldHook` [`0x8F28…6080`](https://uniscan.xyz/address/0x8F28501B07e8D7985b9fef67019A283D7ee56080) on Unichain, driven by the live score | |
| Model inference paid per call and booked as a cost with the provider's request id (marked off-chain) | |

## Tech stack

TypeScript (Node 22, pnpm 9 workspace), Next.js 16 and React 19, Hono 4 with `@x402/hono`, `@x402/hedera`, `@x402/evm` and `@x402/extensions` 2.33, Blocky402 (Hedera) and PayAI (Base) facilitators, Hedera Agent Kit 4 with the SaucerSwap plugin, `@hiero-ledger/sdk`, Hedera Mirror Node, `@hashgraph/hedera-wallet-connect` (HashPack), viem, zod 4, ENSv2 on Ethereum mainnet (ENSIP-25, 26, 28, 31), ERC-8004, Foundry with Solidity 0.8.26 and Uniswap v4-core on Unichain, an OpenAI-compatible model endpoint (`gpt-5-mini`), pm2 and nginx.

## Run it locally

Prerequisites: Node 22 or later, pnpm 9, and Foundry for the hook.

```bash
cp .env.example .env     # every service reads the root .env
pnpm install
pnpm build && pnpm test  # 95 tests
pnpm test:contracts      # 15 Foundry tests
pnpm dev:gateway         # :4020  x402 seller, books, public API
pnpm dev:agent           # the loop
pnpm dev:web             # :3000  landing page, console, docs
```

With no keys the agent runs read-only on live mainnet data and the model is skipped. Set `ENS_MANDATE_READ_MODE=fallback` (local only) for a permissive mandate; the console labels it.

| Variable | What it does |
| --- | --- |
| `HEDERA_OPERATOR_ID`, `HEDERA_OPERATOR_KEY` | The desk account. Unset: read-only, nothing is published or traded |
| `HCS_DECISION_TOPIC_ID`, `HCS_PNL_TOPIC_ID`, `HCS_TRACK_TOPIC_ID` | The three topics. Create them with `pnpm init:topics` |
| `LIVE_EXECUTION` | `false` by default: trades are prepared and costed, never broadcast |
| `SAUCERSWAP_API_KEY` | Needed by the swap plugin for live trades |
| `MAX_TRADE_USD`, `HBAR_FEE_RESERVE`, `POLL_INTERVAL_MS` | Executor caps and the cycle interval (defaults 5, 5, 60000) |
| `X402_ACCEPT_HBAR` | Offer native HBAR next to USDC (default `true`) |
| `X402_EVM_PAY_TO`, `X402_EVM_FACILITATOR_URL` | Add the Base USDC rail. Empty: Hedera only |
| `BUILDER_ACCOUNT_IDS` | Accounts whose payments are booked but never counted as revenue |
| `INTERNAL_SYNC_SECRET` | Shared secret for agent-to-gateway pushes from another host. Unset: loopback only |
| `ENS_SUBNAME`, `ENS_MANDATE_READ_MODE` | Where the mandate lives; `live` (default) fails closed |
| `ERC8004_AGENT_ID` | The ENSIP-25 link. Without it the desk stays paused, by design |
| `UNISWAP_V4_HOOK_ADDRESS`, `HOOK_ORACLE_PRIVATE_KEY` | Drive the hook. Unset: the hook step is skipped |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL` | Any OpenAI-compatible endpoint for the strategist. Unset: the quant plan is the proposal |
| `LLM_MIN_INTERVAL_MS` | While the plan is HOLD, call the model at most this often (default 600000) |

The full list, with comments, is in [`.env.example`](.env.example). The API is documented in [`docs/API.md`](docs/API.md) and the ENS setup in [`docs/ENS.md`](docs/ENS.md).

**Test status (2026-12-05 20:14 UTC):** `ℹ pass 22` kernel, `ℹ pass 29` plugin, `ℹ pass 17` ENS, `ℹ pass 17` agent, `ℹ pass 10` gateway, and `Suite result: ok. 15 passed; 0 failed; 0 skipped` for the hook.

## Deploying

1. **Hedera account.** Create a mainnet account, fund it with a little HBAR, associate USDC (`0.0.456858`) and set the operator variables.
2. **Topics.** `pnpm init:topics`, then paste the three ids into `.env`.
3. **ENS.** Follow [`docs/ENS.md`](docs/ENS.md): register the parent name, `ens:setup`, `ens:register-erc8004`, `ens:publish` (profile and mandate in one multicall), then `ens:delegate grant`.
4. **Hook (optional).** Deploy with [`contracts/uniswap-v4/README.md`](contracts/uniswap-v4/README.md) (CREATE2 address mining for the hook flags), then set the hook variables.
5. **Server.** Build, then run the gateway, agent and web under pm2 with [`deploy/ecosystem.config.cjs`](deploy/ecosystem.config.cjs) behind nginx ([`deploy/nginx-parity.conf`](deploy/nginx-parity.conf)). Start with `LIVE_EXECUTION=false`, watch a few cycles, then switch it on.
6. **First live run.** The desk account was created on 5 December 2026; its first live swaps were at 16:51 and 16:53 UTC that day, and the first outside payment for a quote was at 17:54 UTC.

## Repository map

```
apps/
  agent/            the loop: feeds.ts (data), strategist.ts (model), executor.ts (swaps), hookOracle.ts, index.ts (cycle)
  x402-gateway/     app.ts (x402 seller, retries, books, API), clearance.ts, mirror.ts, hcs.ts, state.ts
  web/              Next.js: / landing, /app console, /docs (15 pages), public/llms.txt (guide for AI agents)
packages/
  quant-kernel/     pure math: microstructure, riskKernel, forecast, economics, guarantee, pool, stats
  parity-plugin/    Hedera Agent Kit plugin, ParityClient, buyer demo
  client-cli/       minimal x402 buyer
contracts/
  ens/              mandate reader (fail closed), profile publishing, ENSIP-25/28/31, ERC-8004, fleet subnames
  uniswap-v4/       ParityLvrShieldHook.sol, deploy and seed scripts, Foundry tests
deploy/             pm2 and nginx config
docs/               API.md, ENS.md
video/              the demo film (Remotion), narration script and pipeline
FEEDBACK.md         notes for the Uniswap Foundation
```

## Use of AI tools

The builder came up with the idea, brainstormed the design with the AI, directed what was built and in what order, and tested the results on mainnet, including the live payments. Claude Code (Anthropic) was used as a coding assistant across the TypeScript services, the Solidity hook, the tests, the docs and the demo film's Remotion code. ElevenLabs was used for the film's sound effects and to time the recorded narration to the visuals; the narration is the builder's own voice, with no AI voiceover and no music. At runtime the desk's strategist is itself a language model, whose output is only ever a proposal to the fixed checks.

## Pre-existing work and credits

- **Libraries:** Uniswap v4-core and forge-std (git submodules, MIT and MIT/Apache-2.0); the hook imports only v4-core files licensed MIT. Open-source npm packages are listed in each `package.json`, including the x402 packages, Hedera Agent Kit, the SaucerSwap plugin and Hono.
- **Deployed third-party contracts and services:** SaucerSwap V2, the Hedera USDC token, Blocky402 and PayAI facilitators, ENS registries on Ethereum mainnet, the ERC-8004 identity registry and the Uniswap v4 PoolManager on Unichain.
- **Data:** SaucerSwap, Kraken and CoinGecko public APIs, and the Hedera Mirror Node.
- **Next.js scaffold** from `create-next-app` for `apps/web`.

## License

[MIT](LICENSE). The Solidity files carry MIT SPDX headers.

---

Parity is an independent hackathon project. It trades small amounts of its own inventory under hard limits; nothing here is financial advice, and forecasts are a public test of calibration, not a promise.
