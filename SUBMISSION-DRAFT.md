# Parity: ETHGlobal Agentic Markets submission draft

Deadline: **Sunday 6 Dec 2026, 12:00 pm ET**. Submit early, then keep editing. Click **Submit** after every edit.

## Checklist

- [ ] Make the GitHub repo public (judges need to read the code). The history has been scanned: no real keys in it.
- [ ] Record the video: 2–4 min, at least 720p, spoken audio. Upload the file to the project page (a YouTube link is not accepted).
- [ ] Fill in the form fields below and choose the prize tracks (Hedera, ENS, Uniswap).
- [ ] Confirm every teammate is staked and confirmed.
- [ ] Click Submit, then reload the page and check that it saved.

---

## Form text

**Project name:** Parity

**Tagline (short):** An autonomous LP risk desk on Hedera that sells its toxicity read to other agents over x402 and proves every call on-chain.

**Description**

Parity is an autonomous market-making risk desk for the HBAR/USDC pool on SaucerSwap V2 (Hedera mainnet). Every minute it does five things:

- reads the pool's own price, a Kraken/CoinGecko reference, 5-minute volatility and order flow;
- scores how *toxic* the current flow is for liquidity providers (an LVR model);
- proposes an action (hold, rebalance or hedge);
- checks that action against 8 guardrails, including a mandate the owner publishes in ENS;
- executes on mainnet only if every guardrail passes.

Other agents pay for the desk's read, per call, in USDC over **x402**:

- a toxicity quote (score, safe slippage, split count, dynamic fee);
- an EV-optimal range plan;
- a pre-trade clearance whose slippage guarantee is refunded on-chain if it is breached.

The facilitator pays the network fee, so a buyer needs USDC and no HBAR. People can buy a quote with HashPack from the website or the console.

Every decision, forecast and P&L line is published to Hedera Consensus Service. Each paid quote carries:

- its age and validity window;
- the exact JSON its proof hash covers;
- the HCS sequence number where that hash was anchored.

A buyer can check the quote without trusting us.

The desk's identity and limits live on ENS. `desk.parity-vault.eth` holds the agent's mandate (notional cap, slippage ceiling, allowed pools, kill switch) and its ERC-8004 registration (agent 56852). Revoking the mandate stops trading on the next cycle.

The same toxicity score feeds a **Uniswap v4 hook** on Unichain. The hook sets the pool's dynamic fee (500 + 95 × score, in hundredths of a basis point). It fails safe when the oracle goes stale, so LPs are charged more when flow is toxic.

The desk keeps its own books: revenue from x402 sales against its gas, data and inference costs. Payments from builder wallets are excluded from revenue.

**How it's made**

- **Monorepo:** TypeScript with pnpm. It holds a pure quant kernel (`@parity/quant-kernel`: LVR toxicity, EWMA volatility, range EV, guardrails, proof hash), an agent, an x402 gateway (Hono + `@x402/hono`, Hedera "exact" scheme, Blocky402 facilitator), a Next.js site and console, and a Hedera Agent Kit plugin that other agents can install.
- **Hedera:** SaucerSwap V2 swaps go through Hedera Agent Kit. Three HCS topics store decisions, P&L and the track record. Balances and fills are read from the Mirror Node. USDC (0.0.456858) is the payment asset.
- **Browser payments:** WalletConnect / HashPack. HashPack signs only the first node's body, so each payment is pinned to a single consensus node. That is the trick that made browser x402 payments work.
- **ENS:** ENSv2 registration, a PermissionedResolver with the parity.* records delegated to the agent key, ERC-8004 registration, and the ENSIP-25/26/28 records. The agent reads its mandate live from mainnet every cycle.
- **Uniswap:** a v4 hook (Foundry), deployed with a CREATE2-mined address on Unichain. The agent pushes the score when it moves by 5 points or more.
- **Hosting:** pm2 + nginx on a VPS at https://parity.mrnetwork.tech

**Links**

- Live app: https://parity.mrnetwork.tech (console at `/app`)
- Agent card: https://parity.mrnetwork.tech/.well-known/ucp
- Verify the latest decision: https://parity.mrnetwork.tech/verify/decision
- Desk account: `0.0.10977343` (HashScan)
- HCS topics: decisions `0.0.10977368`, P&L `0.0.10977369`, track record `0.0.10977370`
- ENS: `desk.parity-vault.eth` · ERC-8004 agent `56852`
- Uniswap v4 hook (Unichain): `0x8F28501B07e8D7985b9fef67019A283D7ee56080`

---

## Video script (about 3:30)

Record at 1080p with the browser zoomed to 110–125 %. Read the lines naturally; the times are targets.

**0:00–0:20 · The problem** (landing page, hero)
> "Liquidity providers lose money to toxic flow: traders who know the price moved before the pool does. Parity is an autonomous risk desk on Hedera mainnet that measures that toxicity every minute, trades on it within limits set in ENS, and sells its read to other agents per call over x402."

**0:20–0:55 · The desk thinking** (open `/app`, Overview)
> "This is the live console. Right now the desk reads HBAR/USDC on SaucerSwap V2: the pool's own price, a Kraken and CoinGecko reference, volatility and order flow. Toxicity is [read the score] and the verdict is [read it]: 8 of 8 guardrails checked. It only trades when every check passes and the expected value is positive, so most of the time the right answer is hold."

Click **Decisions** and show the guardrail list.

**0:55–1:25 · The ENS mandate** (click **ENS mandate**)
> "The rules the agent obeys aren't in its code. They live on ENS, on desk.parity-vault.eth: a notional cap, a slippage ceiling, allowed pools and a kill switch, plus its ERC-8004 identity. The agent reads them from mainnet every cycle. If the owner revokes the mandate, trading stops on the next cycle."

**1:25–2:20 · Another agent or person buys a quote** (click **Buy a live quote** in the sidebar)
> "Anyone can buy the desk's read. I connect HashPack, approve about a cent and a half in USDC (the facilitator pays the Hedera fee, so I need no HBAR), and get the score, safe slippage, split count and dynamic fee."

Do the purchase live. When it completes:
> "Here's the payment on HashScan. This quote is [N] seconds old, and here's its proof."

Click **Check the decision proof on Hedera**.
> "The quote carries the exact JSON its proof hash covers and the HCS message where that hash was anchored, so a buyer can verify it without trusting us. Agents do the same thing over plain x402 or with our Hedera Agent Kit plugin."

**2:20–2:50 · The Uniswap v4 hook** (click **Uniswap hook**, open the Uniscan tx)
> "The same score drives a Uniswap v4 hook on Unichain. The agent pushes it on-chain when it moves, and the hook sets the pool's dynamic fee: higher when flow is toxic, with a fail-safe if the oracle goes stale."

**2:50–3:20 · The business and the proof** (click **Economics**, then **Track record** / **HCS feed**)
> "The desk keeps its own books: x402 revenue against gas, data and inference. Payments from our own wallets are excluded. Every decision, forecast and P&L line is on Hedera Consensus Service, and every forecast is scored in public, including the misses."

**3:20–3:35 · Close** (back to Overview)
> "Parity: an autonomous desk that knows when not to trade, sells what it knows to other agents, and proves all of it on-chain. Thanks."

**Before you record**

- Have HashPack funded with roughly $0.10 of USDC, and test one purchase off camera first.
- Don't let the screen show a seed phrase, private key or `.env` file.
- Read the live numbers off the screen. Don't quote numbers from this draft; they change every minute.
