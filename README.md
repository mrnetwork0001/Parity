# Parity: the liquidity risk desk that pays its own way

Parity is an autonomous agent on **Hedera mainnet** that does two jobs:

1. **It manages its own HBAR/USDC inventory on SaucerSwap V2.** An LLM proposes, a deterministic risk kernel disposes, and every verdict is hashed and anchored to the Hedera Consensus Service (HCS) *before* anything executes.
2. **It sells that judgement to other agents over x402.** Buyers get toxicity quotes, EV-optimal range plans and **pre-trade clearances with a slippage guarantee**. If a cleared swap slips more than Parity promised, the fee is refunded on-chain after the swap is verified on the Mirror Node.

It funds itself: revenue from other agents pays for its HCS fees, swaps, refunds and inference. When the runway shrinks it slows down, stops paying for an LLM, stops trading, and finally stops spending, while still selling quotes.

> **An LLM proposes, deterministic code disposes, and the chain keeps score.**

Built for **ETHGlobal Agentic Markets**:
- Hedera: *Most Profitable Agent* and *Smartest DeFi Agent*
- ENS: *Best Integration of AI Agents with ENSv2*
- Uniswap Foundation: *Build with Uniswap*

---

## What makes it different

| | |
|---|---|
| **Verifiable track record** | Every 15 minutes the agent publishes a falsifiable forecast to HCS (`parity.prediction.v1`): "HBAR stays within ±X bps over the next hour, with 80% confidence." After the horizon it publishes the score (`parity.score.v1`). Anyone can recompute its calibration from the HCS topic; the dashboard has a **Verify on HCS** button that does exactly that in your browser. |
| **Slippage guarantee with on-chain refunds** | `protected-execute` prices the caller's swap on the *live* pool (LP fee + exact single-range price impact), checks toxicity and size, and fixes a guaranteed maximum slippage. `POST /guarantee/claim` reconstructs the caller's fill from Mirror Node records. If the guarantee was breached, the gateway refunds the USDC fee with a Hedera transfer and logs it to HCS. |
| **Value-based pricing** | price = base × margin × regime risk (1 / 1.5 / 2.5) × survival × credibility (0.8–1.2 from the on-chain track record). Advice costs more when it's worth more. |
| **Survival economics** | Runway = treasury ÷ (burn − revenue), from Mirror Node balances and the ledger. The agent moves through THRIVING → CONSERVING (quant-only, 2× slower) → SURVIVAL (no trading, 4× slower) → SHUTDOWN (no spending), and announces each transition on HCS (`parity.mode.v1`). |
| **Principled LP model** | The quant kernel uses the Milionis et al. LVR result: LVR = σ²/8 × value per unit time, amplified by range concentration. It **refuses to LP when fee yield < σ²/8**, and otherwise picks the range width that maximises 24h EV net of churn. |
| **ENS identity, mandate & kill-switch** | On ENSv2 (mainnet), `desk.<name>.eth` carries everything another agent needs:<br>• its ERC-8004 registry link (ENSIP-25)<br>• its endpoints and context (ENSIP-26)<br>• its Hedera and EVM accounts with signed consent (ENSIP-28)<br>• how it wants to be paid, USDC on Hedera (ENSIP-31)<br>• its risk mandate (`parity.*`)<br>The owner can delegate edit rights for only the `parity.*` records to the agent's key, and spin up a fleet of agents as subnames. **Fail-closed:** a missing ENSIP-25 link or an unreadable mandate pauses the desk, and revoking it on ENS stops trading and pauses the Uniswap hook. |
| **Uniswap v4 LVR Shield hook** | A dynamic-fee hook whose fee (5 → 100 bps) follows Parity's toxicity score. It has a staleness fail-safe (max fee if the oracle stops updating) and pauses when the ENS mandate is revoked. |
| **One-line adoption** | `@parity/hedera-agent-kit-plugin` gives any Hedera Agent Kit agent `parity_check_swap_safety`, with a client-side spend cap. |

---

## Architecture

```
 Kraken 5m OHLCV ─┐                                   ┌─> HCS decision topic  (parity.decision.v1, execution, mode, agent-card)
 CoinGecko ───────┤   apps/agent (every 60 s)         ├─> HCS track topic     (parity.prediction.v1, parity.score.v1)
 SaucerSwap V2 ───┼─> collectMarketContext ──> quant kernel ──> LLM strategist ──> risk kernel ──┼─> SaucerSwap V2 swap (Hedera Agent Kit)
 Mirror Node ─────┤   (provenance on every field)  (toxicity, LVR,  (optional,       (8 guardrails, ├─> Uniswap v4 hook setToxicityOracle (Unichain)
 ENS (mainnet) ───┘                                 range EV)        gated by runway) SHA-256 proof)└─> x402 gateway /internal/snapshot
                                                                                                          │
 Other agents ── x402 (USDC via Blocky402) ──> apps/x402-gateway ──> HCS pnl topic (parity.pnl.v1, clearance, refund)
                └── POST /guarantee/claim ───>   (Hono)            ──> on-chain refund (TransferTransaction)
 apps/web (Next.js) ── /status + Mirror Node HCS topics (browser-side verification)
```

| Package | Role |
|---|---|
| [`packages/quant-kernel`](packages/quant-kernel/src) | Pure, tested math: volatility, toxicity, LVR/range EV, risk kernel, forecasts, pool math, guarantee adjudication, pricing, treasury. No I/O. |
| [`apps/agent`](apps/agent/src) | The autonomous loop: data → decision → HCS → execution → forecasts → hook → gateway. |
| [`apps/x402-gateway`](apps/x402-gateway/src) | x402 seller (Hono + `@x402/hono` + `@x402/hedera` + Blocky402), clearances, guarantee claims and refunds, persisted books. API: [`docs/API.md`](docs/API.md). |
| [`apps/web`](apps/web) | Landing page (`/`) and live dashboard (`/app`). |
| [`packages/parity-plugin`](packages/parity-plugin) | Hedera Agent Kit plugin + `ParityClient` + buyer-agent demo. |
| [`packages/client-cli`](packages/client-cli) | Minimal x402 buyer CLI. |
| [`contracts/ens`](contracts/ens) | ENS mandate reader (fail-closed), profile publishing, subnames/fleet, ERC-8004 registration. See [`docs/ENS.md`](docs/ENS.md). |
| [`contracts/uniswap-v4`](contracts/uniswap-v4) | `ParityLvrShieldHook` + deploy/seed scripts. See its [README](contracts/uniswap-v4/README.md) and [`FEEDBACK.md`](FEEDBACK.md). |

---

## How the agent decides

Each cycle ([`runAgentCycle`](apps/agent/src/index.ts#L78)):

1. **Observe, with provenance** ([`feeds.ts`](apps/agent/src/feeds.ts#L137)):
   - the SaucerSwap V2 pool mid from `sqrtPriceX96` (mainnet pool `0.0.3964804`)
   - a reference price: the median of Kraken and CoinGecko
   - 288 Kraken 5-minute returns for EWMA volatility (λ = 0.94, annualised for 5-minute sampling)
   - volume-signed order flow over the last hour
   - the trailing-24h fee APR from SaucerSwap volume/TVL
   - the desk's real balances from the Mirror Node

   Every field carries a `provenance` label shown on the dashboard. Nothing is simulated; missing inputs degrade explicitly.
2. **Score** ([`scorePoolToxicity`](packages/quant-kernel/src/microstructure.ts#L114)): toxicity 0–100 = volatility (40) + cross-venue skew (35) + one-sided flow (25). The regime is CALM, ELEVATED or TOXIC.
3. **Plan** ([`buildRebalancePlan`](packages/quant-kernel/src/microstructure.ts#L225)):
   - LP edge = fee yield − σ²/8.
   - If the edge is ≤ 0: stay out, and hedge inventory delta if it is large.
   - Otherwise evaluate 7 range widths (concentration × P(in range) × (fees − LVR) − churn) and act only if the EV gain beats the friction.
4. **Propose** ([`strategist.ts`](apps/agent/src/strategist.ts#L32)): an optional LLM (any OpenAI-compatible endpoint) sees the snapshot, provenance, warnings, quant plan and limits. It runs only when the treasury is THRIVING; otherwise the quant plan is the proposal.
5. **Dispose** ([`evaluateDecision`](packages/quant-kernel/src/riskKernel.ts#L40)): 8 guardrails:
   - ENS mandate active (kill-switch)
   - pool allowlist
   - notional cap
   - LTV cap
   - slippage cap
   - **quant agreement** (an LLM can't trade against the model)
   - positive-EV gate
   - treasury survival

   The verdict is hashed (SHA-256 over inputs, checks and verdict) and anchored to HCS.
6. **Execute** ([`executeApprovedAction`](apps/agent/src/executor.ts#L150)):
   - Size the swap toward 50/50, capped by the mandate, `MAX_TRADE_USD` and an HBAR fee reserve.
   - **Quote first.** The SaucerSwap plugin's swap has no slippage limit, so the desk refuses when the quoted all-in cost exceeds the mandate ([line 209](apps/agent/src/executor.ts#L209)).
   - Then swap via Hedera Agent Kit `swap_v2_tool` ([line 217](apps/agent/src/executor.ts#L217)) and book the real cost (LP fee, impact and the network fee from the Mirror Node).
7. **Commit and score forecasts** on HCS, **drive the Uniswap hook**, and **push to the gateway**, which returns the unified books.

---

## Economic model

| Revenue | Costs (all booked in the ledger and published to HCS `parity.pnl.v1`) |
|---|---|
| x402 fees in USDC (`0.0.456858`) from **other** accounts: `toxicity-quote`, `rebalance-plan`, `protected-execute` | HCS message fees (actual fee read from each transaction record, batched every 10 min), on-chain |
| | SaucerSwap swap costs (LP fee + impact + network fee), on-chain |
| | Guarantee refunds, on-chain |
| | LLM inference (card-billed, estimated per call, **marked off-chain**) |

- **Builder exclusion:** payments from the operator account or any `BUILDER_ACCOUNT_IDS` are booked but excluded from revenue ([`computeUnitEconomics`](packages/quant-kernel/src/economics.ts#L19)).
- **Unified books:** the gateway (revenue) and the agent (costs) merge into one ledger. The agent reads it back each cycle for its reasoning mode and runway.
- **Persistence:** the books survive restarts (`.parity/*.json`), and HCS is the durable public record.
- **Pricing:** [`computeEndpointPricing`](packages/quant-kernel/src/economics.ts#L111). **Runway:** [`computeTreasuryState`](packages/quant-kernel/src/economics.ts#L162).

---

## Setup (mainnet)

Requirements: Node ≥ 22, pnpm 9, Foundry (for the hook).

```bash
cp .env.example .env          # every service loads the root .env
pnpm install
pnpm build && pnpm test       # 20 kernel + 16 agent + 5 gateway + 29 plugin + 17 ENS tests
pnpm test:contracts           # 15 Foundry tests for the v4 hook
```

1. **Hedera account.** Create a mainnet account for the agent and fund it with a little HBAR and USDC (`0.0.456858`; associate the token). Set `HEDERA_OPERATOR_ID` / `HEDERA_OPERATOR_KEY`.
2. **HCS topics.** Run `pnpm init:topics` and paste the three topic ids into `.env`.
3. **ENS identity & mandate.** Follow [`docs/ENS.md`](docs/ENS.md):
   - register the parent name;
   - run `ens:setup` (subname and resolver);
   - run `ens:register-erc8004` and put the printed `ERC8004_AGENT_ID` in `.env`;
   - run `ens:publish` (profile and mandate in one multicall);
   - run `ens:delegate grant`.

   Without the ENSIP-25 link the desk stays paused, by design.
4. **SaucerSwap.** Set `SAUCERSWAP_API_KEY` (required by the swap plugin). Keep `LIVE_EXECUTION=false` for a dry run first.
5. **x402.** The defaults point to the Blocky402 mainnet facilitator; set `BLOCKY402_API_KEY` if it requires one.
6. **Uniswap hook (optional).** Deploy to Unichain with `contracts/uniswap-v4/README.md`, then set `UNISWAP_V4_HOOK_ADDRESS` and `HOOK_ORACLE_PRIVATE_KEY`.

```bash
pnpm dev:gateway     # :4020  x402 seller + discovery + guarantees
pnpm dev:agent       # the autonomous loop
pnpm dev:web         # :3000  landing page + /app dashboard
```

Local development without keys: the agent runs read-only on live mainnet data. Set `ENS_MANDATE_READ_MODE=fallback` (local only) to use a permissive default mandate; the dashboard labels it.

### Being paid by another agent

```bash
# As a counterparty (a different account from the builder's):
BUYER_ACCOUNT_ID=0.0.x BUYER_PRIVATE_KEY=... pnpm demo:buyer               # pay for a clearance (dry run: no swap)
BUYER_ACCOUNT_ID=0.0.x BUYER_PRIVATE_KEY=... pnpm demo:buyer -- --execute  # clearance -> real swap -> guarantee claim
```

Other teams can integrate in one line with the plugin; see [`packages/parity-plugin/README.md`](packages/parity-plugin/README.md).

---

## Prize mapping

| Requirement | Where |
|---|---|
| **Hedera: Most Profitable Agent** | |
| Own Hedera account that earns and spends | Operator account: x402 revenue in ([`onAfterSettle`](apps/x402-gateway/src/app.ts#L223)); HCS fees, swaps and refunds out |
| Ledger viewable on HashScan | Every on-chain ledger entry has a tx id; the dashboard links each one; also published on HCS |
| Revenue from non-builder counterparties | Builder exclusion in `computeUnitEconomics`; unique external payers shown |
| Adaptive (prices, spending, graceful shutdown) | `computeEndpointPricing`, `computeTreasuryState`, `parity.mode.v1` |
| Extras: HCS ledger, UCP discovery, ERC-8004 identity, other teams' agents | `parity.pnl.v1`; `/.well-known/ucp` (UCP card) and `/agent.json` (ERC-8004 registration file); `ens:register-erc8004`; the plugin |
| **Hedera: Smartest DeFi Agent** | |
| Decides and executes a DeFi action | SaucerSwap V2 swap via Hedera Agent Kit after the risk kernel approves |
| Live data, guardrails, HCS audit trail | `feeds.ts`, 8 guardrails, `parity.decision.v1` with the proof hash |
| **ENS** | ENSv2 subname with ENSIP-25 (ERC-7930 registry key), ENSIP-26 agent records, ENSIP-28 owned accounts with EIP-712 consent, ENSIP-31 payment preferences, scoped record delegation to the agent, fleet subnames, fail-closed mandate driving trading and the hook: [`docs/ENS.md`](docs/ENS.md), [`contracts/ens/src`](contracts/ens/src) |
| **Uniswap** | v4 hook driven by the agent: [`contracts/uniswap-v4/README.md`](contracts/uniswap-v4/README.md) (line-level table), [`FEEDBACK.md`](FEEDBACK.md) |

---

## Honest limitations

- **Inventory desk, not an NFT LP manager (yet).** The desk trades its inventory to the ratio the chosen range requires. Minting and burning SaucerSwap V2 position NFTs is on the roadmap. The range is tracked as a target in agent memory.
- **No Bonzo borrowing.** The LTV guardrail is in the kernel, but the desk holds no borrow position (provenance says so).
- **Price impact is an approximation.** Impact is exact within the active liquidity range. Orders that would cross ranges are refused at clearance ("split the order").
- **No on-chain slippage bound in the plugin.** The SaucerSwap plugin swap has no `amountOutMinimum`, so the desk quotes immediately before swapping and caps size. Prices can still move between quote and fill.
- **LLM cost is off-chain.** Inference is card-billed, so it is booked as an off-chain estimate and labelled.
- **Forecasts are scored against the latest reference price** at the first cycle after the horizon (≤ 1 poll interval late).

## Roadmap

1. SaucerSwap V2 position NFT management (mint/collect/burn) so the desk earns LP fees directly.
2. Pay data vendors over x402 (other teams' agents) and subcontract quotes.
3. Bonzo Finance borrow/repay for true delta-neutral hedging.
4. Multi-pool coverage and a public calibration leaderboard on HCS.
5. Use Mirror Node HCS history to bootstrap credibility across restarts and across deployments.
