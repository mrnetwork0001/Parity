# Parity LVR-Shield: a Uniswap v4 dynamic-fee hook

`ParityLvrShieldHook` is a Uniswap v4 hook that sets the LP fee of a pool **per swap**, using the
LVR (loss-versus-rebalancing) toxicity score computed off-chain by the Parity agent. When flow is calm,
LPs charge 5 bps to stay competitive. When flow is toxic (informed or arbitrage flow that LPs lose to),
the fee rises to 100 bps. If the agent's ENSv2 mandate is breached, swaps are paused. If the agent goes
silent, the hook does not keep trusting an old score: it charges the maximum fee until the agent
reports again.

```
Parity agent (apps/agent)                         Uniswap v4 (Unichain / Ethereum)
 ├─ quant-kernel: LVR toxicity score 0..100        ┌──────────────────────────────────┐
 ├─ ENSv2 mandate check: paused?                   │ PoolManager                      │
 └─ HookOraclePublisher.maybePublish(score, paused)│   └─ beforeSwap ─► ParityLvrShield│
        │  setToxicityOracle(uint8,bool)           │        fee = 500 + 95*score      │
        └─────────────────────────────────────────►│        stale?  -> 10_000         │
                                                   │        paused? -> revert         │
                                                   └──────────────────────────────────┘
```

## Fee curve

Fees are in hundredths of a bip (the v4 LP fee unit; `1_000_000` = 100%).

| Toxicity score | LP fee | In bps |
| --- | --- | --- |
| 0 (calm) | `500` | 5 bps |
| 10 | `1_450` | 14.5 bps |
| 50 | `5_250` | 52.5 bps |
| 90 | `9_050` | 90.5 bps |
| 100 (toxic) | `10_000` | 100 bps |
| oracle stale | `10_000` (`MAX_FEE`) | 100 bps |
| `paused == true` | swap reverts (`MandatePaused`) | n/a |

`fee = BASE_FEE + score * MAX_TOXICITY_SLOPE = 500 + 95 * score`. The same curve is used by
`@parity/quant-kernel` off-chain, so the agent's dashboard and the chain agree.

The pool must be created with `fee = LPFeeLibrary.DYNAMIC_FEE_FLAG`; `beforeInitialize` rejects
static-fee pools. `beforeSwap` returns `fee | LPFeeLibrary.OVERRIDE_FEE_FLAG`, so the fee applies to that
swap only and no extra `updateDynamicLPFee` call is needed.

### Staleness fail-safe

The hook records `lastUpdatedBlock` on every `setToxicityOracle` call. If
`block.number - lastUpdatedBlock > maxStalenessBlocks`, then:

- `beforeSwap` charges `MAX_FEE` (10_000 = 100 bps) instead of the stored score's fee, and emits
  `StaleOracleFailSafe(poolId, lastUpdatedBlock, currentBlock, fee)` along with the usual `SwapShielded`.
- `currentFee()` (view) returns `MAX_FEE`, and `isStale()` returns `true`.
- `previewDynamicFee()` still returns the curve for the **stored** score. It shows what the oracle last
  said, not what a swap pays. Use `currentFee()` for the fee a swap would actually pay in this block.

This fails safe in the LPs' favour: if the agent crashes or its key runs out of gas during a volatile
period, LPs are not left charging 5 bps to arbitrageurs.

`maxStalenessBlocks` is set in the constructor and can be changed by the owner (`setMaxStalenessBlocks`).
The deploy script defaults to about 30 minutes of blocks: **1800** on Unichain (1 s blocks) and **150** on
Ethereum / Sepolia (12 s blocks). The agent's heartbeat (`HOOK_HEARTBEAT_MS`, default 10 min) must be
shorter than this window.

### Access control

| Function | Who |
| --- | --- |
| `setToxicityOracle(score, paused)` | `guardianOracle` (the Parity agent) or `owner` |
| `setGuardianOracle`, `setMaxStalenessBlocks`, `transferOwnership` | `owner` only (`OnlyOwner` error) |
| `beforeInitialize`, `beforeSwap` | `PoolManager` only |

## Official PoolManager addresses

Source: <https://developers.uniswap.org/docs/protocols/v4/deployments> (fetched 2026-12-04; the old
`docs.uniswap.org/contracts/v4/deployments` URL redirects there). We also checked with `cast code` that each
address has code on its chain and that the CREATE2 deployer `0x4e59b44847b379578588920cA78FbF26c0B4956C`
exists on all four chains.

| Chain | Chain id | PoolManager | Default RPC used below |
| --- | --- | --- | --- |
| **Unichain** (default) | 130 | `0x1F98400000000000000000000000000000000004` | `https://mainnet.unichain.org` |
| Ethereum | 1 | `0x000000000004444c5dc75cB358380D2e3dE08A90` | your provider |
| Unichain Sepolia | 1301 | `0x00B036B58a818B1BC34d502D3fE730Db729e62AC` | `https://sepolia.unichain.org` |
| Sepolia | 11155111 | `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` | your provider |

The scripts pick the PoolManager from `block.chainid` (`ParityV4Addresses` in
`script/DeployParityHook.s.sol`). Set `POOL_MANAGER` to override it.

## Build and test

```bash
cd contracts/uniswap-v4
forge build
forge test -vv
```

## Deploy

Two scripts, run in order:

1. `script/DeployParityHook.s.sol:DeployParityHook` mines a CREATE2 salt so that the hook address has
   **exactly** the `BEFORE_INITIALIZE` and `BEFORE_SWAP` bits set in its low 14 bits
   (`Hooks.ALL_HOOK_MASK`). It then deploys through the canonical CREATE2 deployer
   `0x4e59b44847b379578588920cA78FbF26c0B4956C`. The miner (`ParityHookMiner`) is inline because
   v4-periphery's `HookMiner` is not vendored in this repo.
2. `script/SeedParityPool.s.sol:SeedParityPool` deploys two **mock** ERC20s (`pHBAR`, `pUSDC`) and v4-core's
   `PoolModifyLiquidityTest` and `PoolSwapTest` routers. It then initializes a dynamic-fee pool wired to the
   hook, adds liquidity in the range -600..600 ticks around price 1, can push a demo score, and makes one demo
   swap so that a `SwapShielded` event appears on-chain.

| Env var | Script | Meaning |
| --- | --- | --- |
| `HOOK_OWNER` | deploy | hook admin (required) |
| `HOOK_ORACLE` | deploy | Parity agent address allowed to publish scores (required) |
| `MAX_STALENESS_BLOCKS` | deploy | staleness window in blocks (default 1800 on Unichain, 150 on Ethereum) |
| `HOOK_SALT_START` | deploy | first salt to try (default 0) |
| `POOL_MANAGER` | both | override the official PoolManager for the chain |
| `HOOK_ADDRESS` | seed | the deployed hook (required) |
| `DEMO_TOXICITY_SCORE` | seed | optional 0..100; the broadcaster must be the hook owner or oracle |
| `MODIFY_LIQUIDITY_ROUTER`, `SWAP_ROUTER` | seed | reuse existing test routers instead of deploying new ones |
| `CONFIRM_MAINNET` | both | must be `true` on chain 1 or 130, otherwise the script refuses to run |

### Mainnet (default: Unichain)

> **Real funds warning.** These commands send real mainnet transactions and spend real ETH on gas from
> `$DEPLOYER_PRIVATE_KEY`. Run them without `--broadcast` first to simulate.
>
> **The seed script uses mock tokens.** `pHBAR` and `pUSDC` are freshly deployed, freely mintable test ERC20s
> with **no value**. They are not HBAR or USDC. The seeded pool is a public, verifiable demo of the hook on
> the real v4 PoolManager. It is not real liquidity, and nobody should trade value into it.
>
> **Gas measured** by replaying both scripts on a local anvil fork of Unichain mainnet (2026-12-04):
> the deploy uses about 1.10M gas and the seed about 5.91M gas. At the Unichain gas price we observed
> (about 0.0015 gwei), that is a few millionths of an ETH, plus the OP-stack L1 data fee. On Ethereum
> mainnet at about 1.7 gwei, it is about 0.002 ETH for the deploy and about 0.01 ETH for the seed. Gas prices
> change, so check before you broadcast.

```bash
cd contracts/uniswap-v4
export DEPLOYER_PRIVATE_KEY=0x...            # funded on Unichain mainnet
export HOOK_OWNER=0x...                      # team multisig or deployer
export HOOK_ORACLE=0x...                     # address of HOOK_ORACLE_PRIVATE_KEY used by the agent

# 1. Deploy the hook to Unichain mainnet (chain 130)
CONFIRM_MAINNET=true forge script script/DeployParityHook.s.sol:DeployParityHook \
  --rpc-url https://mainnet.unichain.org --private-key $DEPLOYER_PRIVATE_KEY --broadcast

# 2. Seed a demo pool (MOCK tokens) and do one demo swap
CONFIRM_MAINNET=true HOOK_ADDRESS=0x<hook from step 1> DEMO_TOXICITY_SCORE=40 \
forge script script/SeedParityPool.s.sol:SeedParityPool \
  --rpc-url https://mainnet.unichain.org --private-key $DEPLOYER_PRIVATE_KEY --broadcast
```

For Ethereum mainnet, use the same commands with `--rpc-url $ETH_MAINNET_RPC_URL`. Before you
broadcast, consider raising `MAX_STALENESS_BLOCKS` above 150 if you also lengthen the agent's heartbeat.

To publish verified source on Uniscan or Etherscan, add forge's `--verify` flags for that explorer. We have
not tested this yet.

`DEMO_TOXICITY_SCORE` only works if the broadcaster is the hook owner or oracle. Otherwise leave it unset.

### Testnets

No `CONFIRM_MAINNET` needed. The PoolManager is picked from the chain id.

```bash
# Unichain Sepolia (1301)
forge script script/DeployParityHook.s.sol:DeployParityHook \
  --rpc-url https://sepolia.unichain.org --private-key $DEPLOYER_PRIVATE_KEY --broadcast
HOOK_ADDRESS=0x<hook> DEMO_TOXICITY_SCORE=40 forge script script/SeedParityPool.s.sol:SeedParityPool \
  --rpc-url https://sepolia.unichain.org --private-key $DEPLOYER_PRIVATE_KEY --broadcast

# Ethereum Sepolia (11155111)
forge script script/DeployParityHook.s.sol:DeployParityHook \
  --rpc-url $SEPOLIA_RPC_URL --private-key $DEPLOYER_PRIVATE_KEY --broadcast
HOOK_ADDRESS=0x<hook> forge script script/SeedParityPool.s.sol:SeedParityPool \
  --rpc-url $SEPOLIA_RPC_URL --private-key $DEPLOYER_PRIVATE_KEY --broadcast
```

The Uniswap docs list existing test routers on both testnets. You can reuse them with
`MODIFY_LIQUIDITY_ROUTER` and `SWAP_ROUTER`:

- Unichain Sepolia: `PoolModifyLiquidityTest` `0x5fa728c0a5cfd51bee4b060773f50554c0c8a7ab`, `PoolSwapTest` `0x9140a78c1a137c7ff1c151ec8231272af78a99a4`
- Sepolia: `PoolModifyLiquidityTest` `0x0c478023803a644c94c4ce1c1e7b9a087e411b0a`, `PoolSwapTest` `0x9b6b46e2c869aa39918db7f52f5557fe577b6eee`

No test routers are listed for mainnet, so on mainnet the seed script deploys its own.

### Deployed addresses

_Not deployed yet. After broadcasting, record the hook, pool id and demo swap tx here (the scripts print them)._

| Chain | Hook | Pool id | Demo swap tx |
| --- | --- | --- | --- |
| Unichain (130) | TBD | TBD | TBD |

## How the Parity agent drives the hook

`apps/agent/src/hookOracle.ts` exports `HookOraclePublisher`. Every agent cycle calls:

```ts
import { HookOraclePublisher, loadHookOracleConfig } from "./hookOracle.js";

const hookOracle = new HookOraclePublisher(loadHookOracleConfig());
// each cycle, after the quant-kernel scores LVR toxicity and the ENSv2 mandate is checked:
const result = await hookOracle.maybePublish(toxicityScore, mandatePaused);
// result.status: "published" | "skipped" | "disabled" | "error"  (never throws)
// result.explorerUrl -> e.g. https://uniscan.xyz/tx/0x...
const onchain = await hookOracle.readState(); // { toxicityScore, paused, lastUpdatedBlock, currentFee }
```

- The score is rounded and clamped to an integer in `0..100`.
- A tx is sent only if the score moved by at least `HOOK_MIN_SCORE_DELTA` (default 5), the pause flag
  flipped, or `HOOK_HEARTBEAT_MS` (default 10 min) passed since the last write. The heartbeat keeps the hook
  out of the staleness fail-safe, so the agent loop must call `maybePublish` at least once per heartbeat.
- Env: `HOOK_CHAIN_ID` (default `130`), `HOOK_RPC_URL` (optional for chains 130/1/1301/11155111),
  `UNISWAP_V4_HOOK_ADDRESS`, `HOOK_ORACLE_PRIVATE_KEY` (must be the hook's `guardianOracle` or `owner`),
  `HOOK_MIN_SCORE_DELTA`, `HOOK_HEARTBEAT_MS`. If the hook address or key is missing, the publisher returns
  `disabled` and sends nothing.

The publisher was exercised against a local anvil fork of Unichain mainnet, using a hook deployed by the
scripts above. Results: initial publish → `published`; a 2-point move → `skipped`; a pause flip →
`published`; a non-oracle key → `error (OnlyAuthorizedOracle)`. Unit tests:
`apps/agent/test/hookOracle.test.ts`.

## Verify the integration

| What | Where |
| --- | --- |
| Hook contract (implements `IHooks`) | [`src/ParityLvrShieldHook.sol` L20](src/ParityLvrShieldHook.sol#L20) |
| Permissions: only `beforeInitialize` + `beforeSwap`, checked against the address bits | [`src/ParityLvrShieldHook.sol` L79-L96](src/ParityLvrShieldHook.sol#L79-L96) |
| Fee constants `BASE_FEE` / `MAX_TOXICITY_SLOPE` / `MAX_FEE` | [`src/ParityLvrShieldHook.sol` L52-L54](src/ParityLvrShieldHook.sol#L52-L54) |
| Oracle entry point `setToxicityOracle` | [`src/ParityLvrShieldHook.sol` L127-L133](src/ParityLvrShieldHook.sol#L127-L133) |
| Fee curve `feeForScore` / `previewDynamicFee` | [`src/ParityLvrShieldHook.sol` L140-L149](src/ParityLvrShieldHook.sol#L140-L149) |
| Staleness rule `isStale` / `currentFee` | [`src/ParityLvrShieldHook.sol` L152-L160](src/ParityLvrShieldHook.sol#L152-L160) |
| Dynamic-fee-only pools (`beforeInitialize`) | [`src/ParityLvrShieldHook.sol` L166-L174](src/ParityLvrShieldHook.sol#L166-L174) |
| `beforeSwap`: pause revert, stale fail-safe, `OVERRIDE_FEE_FLAG` | [`src/ParityLvrShieldHook.sol` L176-L193](src/ParityLvrShieldHook.sol#L176-L193) |
| Owner-only admin + `transferOwnership` | [`src/ParityLvrShieldHook.sol` L105-L120](src/ParityLvrShieldHook.sol#L105-L120) |
| Inline CREATE2 hook-address miner (`Hooks.ALL_HOOK_MASK`) | [`script/DeployParityHook.s.sol` L12-L35](script/DeployParityHook.s.sol#L12-L35) |
| Official PoolManager per chain | [`script/DeployParityHook.s.sol` L45-L51](script/DeployParityHook.s.sol#L45-L51) |
| Deploy via CREATE2 deployer `0x4e59…956C` | [`script/DeployParityHook.s.sol` L87-L89, L127-L134](script/DeployParityHook.s.sol#L127-L134) |
| Dynamic-fee pool init + liquidity + demo swap | [`script/SeedParityPool.s.sol` L85-L113](script/SeedParityPool.s.sol#L85-L113) |
| Tests: fee endpoints, staleness → max fee, pause, auth, ownership, mined address | [`test/ParityLvrShieldHook.t.sol` L51-L328](test/ParityLvrShieldHook.t.sol#L51-L328) |
| Off-chain publisher `HookOraclePublisher.maybePublish` → `setToxicityOracle` | [`apps/agent/src/hookOracle.ts` L267-L319](../../apps/agent/src/hookOracle.ts#L267-L319) |
| Rate-limit rule `shouldPublish` (delta / pause / heartbeat) | [`apps/agent/src/hookOracle.ts` L162-L184](../../apps/agent/src/hookOracle.ts#L162-L184) |
| Chain defaults (Unichain 130) + PoolManagers in TS | [`apps/agent/src/hookOracle.ts` L51-L70](../../apps/agent/src/hookOracle.ts#L51-L70) |
| On-chain reads `readState` | [`apps/agent/src/hookOracle.ts` L321-L343](../../apps/agent/src/hookOracle.ts#L321-L343) |
