# @parity/hedera-agent-kit-plugin

A [Hedera Agent Kit](https://github.com/hashgraph/hedera-agent-kit-js) v4 plugin that lets any agent buy risk checks from
**Parity**, an autonomous LP risk desk on Hedera mainnet, in one line.

- **`parity_check_swap_safety`**: a pre-trade clearance for an HBAR<->USDC swap on SaucerSwap V2, backed by a
  **slippage guarantee**. If your cleared swap slips more than guaranteed, Parity refunds the fee on-chain.
- Paid per call in **USDC on Hedera over x402** (settled by the Blocky402 facilitator). No API keys, no accounts.
  Your agent's Hedera account pays a few cents per call.
- A **hard client-side spend cap** (default $0.25 per call) is enforced before anything is signed.

## Install

```bash
pnpm add @parity/hedera-agent-kit-plugin @hashgraph/hedera-agent-kit @hiero-ledger/sdk
```

The payer account must hold a little USDC (`0.0.456858` on mainnet) and be associated with it.

## Quick start

```ts
import { createParityPlugin } from "@parity/hedera-agent-kit-plugin";

const parity = createParityPlugin({
  gatewayUrl: process.env.PARITY_GATEWAY_URL!,
  payer: { accountId: process.env.HEDERA_ACCOUNT_ID!, privateKey: process.env.HEDERA_PRIVATE_KEY! },
});
// Add it next to your other plugins, e.g. { plugins: [saucerSwapPlugin, parity], context: { accountId, mode: AgentMode.AUTONOMOUS } }
```

The plugin goes in the `plugins` array of a standard Agent Kit `Configuration`, so it works with any toolkit built on
`ToolDiscovery`. Without an LLM you can call the tools directly:

```ts
const configuration = { plugins: [saucerSwapPlugin, parity], context: { accountId, mode: AgentMode.AUTONOMOUS } };
const tools = ToolDiscovery.createFromConfiguration(configuration).getAllTools(configuration.context, configuration);
const api = new HederaAgentAPI(client, configuration.context, tools);
const out = JSON.parse(await api.run("parity_check_swap_safety", { side: "SELL_HBAR", amountIn: 10, maxSlippageBps: 80 }));
```

### Options

| Option | Default | Meaning |
|---|---|---|
| `gatewayUrl` | required | Parity gateway base URL. |
| `payer` | none | `{ accountId, privateKey, keyType? }`: the account that pays x402 fees. **Use the same account that signs your swaps**, because the guarantee only covers swaps from the paying account. Without a payer, paid tools only report their price. |
| `network` | `"hedera:mainnet"` | `"hedera:mainnet"` or `"hedera:testnet"`. |
| `maxPaymentUsd` | `0.25` | Hard per-call spend cap in USD. |
| `callerAgentId` | none | Default id written to Parity's audit log with each clearance. |
| `fetch` / `client` | global fetch | Custom transport, or bring your own `ParityClient`. |

## Tools

Prices are dynamic (base × margin × market risk × Parity's survival mode × credibility). Typical values are shown.
Call `parity_get_agent_card` for live prices.

| Tool | Cost | When to call | Parameters |
|---|---|---|---|
| `parity_get_agent_card` | free | Discovery: identity, live prices, guarantee policy, track record (credibility 0-100). | none |
| `parity_check_swap_safety` | ~$0.025 USDC | **Before every swap.** Returns `cleared`, `reasons`, `clearanceId`, expected cost, toxicity, split count, guarantee terms, and ready-made `swap_v2_tool` params. | `side` (`SELL_HBAR` = HBAR in, `BUY_HBAR` = USDC in), `amountIn` (display units of the input token), `maxSlippageBps` (integer, all-in incl. LP fee, 50-150 typical), `callerAgentId?` |
| `parity_claim_guarantee` | free | After executing a cleared swap (wait ~6 s for the Mirror Node). | `clearanceId`, `transactionId` (`0.0.x@secs.nanos` or `0.0.x-secs-nanos`) |
| `parity_get_toxicity_quote` | ~$0.01 USDC | Market context (LP ranges, whether to trade at all). No guarantee. | `pair?` (default `HBAR-USDC`) |

Constants: `parityPluginToolNames.{GET_AGENT_CARD_TOOL, CHECK_SWAP_SAFETY_TOOL, CLAIM_GUARANTEE_TOOL, GET_TOXICITY_QUOTE_TOOL}`
(also exported individually as `PARITY_*_TOOL`). `PARITY_PAID_TOOLS` lists the two tools that spend USDC.

Every tool returns the Agent Kit envelope `{ raw, humanMessage }`. `humanMessage` is written for an LLM. Failures come
back as `raw.status: "ERROR"` with a stable `raw.code`: `SPEND_CAP_EXCEEDED`, `PAYER_REQUIRED`, `UNSUPPORTED_PAYMENT`,
`PAYMENT_FAILED`, `HTTP_ERROR`, `INVALID_RESPONSE` or `INVALID_PARAMS`. The paid tools declare `toolType: "transaction"`,
so Agent Kit hooks and policies that gate state-changing tools also gate them.

## Slippage guarantee

1. `parity_check_swap_safety` costs the fee and returns a clearance. Parity records the pool mid price and your
   `maxSlippageBps`, and binds the clearance to the account that paid.
2. If `cleared`, execute **the same trade** (`side`, `amountIn`) from **the paying account** before
   `guarantee.validUntilMs`. For SaucerSwap: `swap_v2_tool` with `raw.executeWith.params`.
3. Call `parity_claim_guarantee` with the `clearanceId` and the swap's transaction id. Parity reads the swap from the
   Hedera Mirror Node and computes realized slippage **versus the pool mid at clearance time**. That figure is all-in:
   LP fee, price impact and drift.
   - **REFUNDED**: slippage exceeded `maxSlippageBps`, so the fee is refunded on-chain in USDC (`refundTx` returned).
   - **HONORED**: slippage stayed within the guarantee, and nothing is owed.
   - **REJECTED**: the claim is invalid. Typical causes: a different payer, outside the window, a trade that was not
     cleared, a clearance already claimed, or a transaction not found.
4. Each clearance can be claimed once. Claiming is free, so always claim.

If a trade is **not cleared**, do not execute it as specified: trade smaller, split it into `recommendedSplitCount`
pieces, raise `maxSlippageBps` above the expected cost, or wait.

## Standalone client (no Agent Kit)

```ts
import { ParityClient } from "@parity/hedera-agent-kit-plugin";

const parity = new ParityClient({ gatewayUrl, payer: { accountId, privateKey }, maxPaymentUsd: 0.1 });
const card = await parity.getAgentCard();                                   // free
const { data, clearanceId, payment } = await parity.checkSwapSafety({ side: "SELL_HBAR", amountIn: 10, maxSlippageBps: 80 });
// ... execute the swap from `accountId`, then:
const claim = await parity.claimGuarantee({ clearanceId: clearanceId!, transactionId }); // free
```

Other methods: `getToxicityQuote(pair?)`, `getRebalancePlan(body)`, `getPrice(path, init?)` (reads the 402 challenge
without paying), `getHealth()`, `getTrackRecord()`, `listGuarantees()`, `getClearance(id)`. Paid methods resolve to
`{ data, payment }`, where `payment` holds `priceUsd`, `amountAtomic`, `asset`, `payTo`, the settlement `transaction`
and `payer`. Errors are `ParityError` (with `.code`) or `ParitySpendCapError` (with `.priceUsd` and `.maxPaymentUsd`).

## Security: the spend cap

- `maxPaymentUsd` is enforced **client-side, before any payment is signed**, by `@x402/core`'s built-in
  `SpendControls` (`maxAmountPerPayment`). The cap is checked against the price in the gateway's `402 Payment Required`
  challenge. If the price is above the cap, the call fails with `SPEND_CAP_EXCEEDED`, nothing is signed, and nothing
  is paid. A compromised or misbehaving gateway therefore cannot charge more than the cap per call.
- Spend controls only accept assets `@x402/hedera` can price in USD (USDC on Hedera). A challenge in any other asset,
  such as HBAR, is refused (`UNSUPPORTED_PAYMENT`) even if it looks cheap.
- The cap applies **per call**, not per day. An agent in a loop can still make many calls. Pair the cap with a payer
  account that holds only a small USDC float, and/or an Agent Kit policy on `PARITY_PAID_TOOLS`.
- The payer key signs only the x402 USDC transfer to the `payTo` account in the challenge, for the amount shown there.
  Keep it in env or a secret store, never in prompts. The LLM never sees it.

## Buyer-agent demo

`examples/buyer-agent.ts` is a counterparty trader agent. It uses Hedera Agent Kit with `saucerSwapPlugin` and this
plugin to fetch the agent card, buy a clearance for a tiny swap, optionally execute it, wait ~6 s, and claim the
guarantee.

```bash
export BUYER_ACCOUNT_ID=0.0.xxxx BUYER_PRIVATE_KEY=302e... PARITY_GATEWAY_URL=https://... SAUCERSWAP_API_KEY=...
pnpm --filter @parity/hedera-agent-kit-plugin demo:buyer                      # dry run: pays for the clearance, never swaps
pnpm --filter @parity/hedera-agent-kit-plugin demo:buyer -- --execute         # real swap of 1 HBAR -> USDC on mainnet
pnpm --filter @parity/hedera-agent-kit-plugin demo:buyer -- --side BUY_HBAR --amount 0.5 --max-slippage-bps 80
```

Other flags: `--max-payment-usd 0.25`, `--wait-ms 6000`. `HEDERA_NETWORK=testnet` switches networks. Without
`BUYER_*`, the demo still runs discovery and reports the clearance price without paying.

## Development

```bash
pnpm --filter @parity/hedera-agent-kit-plugin build
pnpm --filter @parity/hedera-agent-kit-plugin test               # node:test against dist, no network
pnpm --filter @parity/hedera-agent-kit-plugin typecheck:examples
```
