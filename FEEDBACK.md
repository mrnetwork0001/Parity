> **Draft: the team must review and edit this before submitting.** It was drafted during development from
> problems we actually hit. Check every point, cut anything you don't agree with, and add your own. Then
> submit it at <https://developers.uniswap.org/hackathon-feedback>.

# Uniswap v4 developer feedback: Parity LVR-Shield hook

**Project:** Parity, an autonomous LP-risk agent. It computes an LVR toxicity score (0–100) off-chain and
pushes it to a Uniswap v4 dynamic-fee hook (`contracts/uniswap-v4/src/ParityLvrShieldHook.sol`). The hook
charges 5 bps when flow is calm and 100 bps when it is toxic, pauses swaps when the agent's mandate is
breached, and falls back to the maximum fee if the agent's score goes stale.

**What we touched:** `IHooks`, `Hooks` permission bits and address mining, `LPFeeLibrary` dynamic fees and
`OVERRIDE_FEE_FLAG`, v4-core's test `Deployers`, `PoolSwapTest` and `PoolModifyLiquidityTest`, Foundry
scripts against the official PoolManagers on Unichain, Ethereum, Unichain Sepolia and Sepolia, and viem for
the off-chain oracle writer.

## What worked well

- **Returning a fee override from `beforeSwap` is a great primitive.** Our whole product fits in one line:
  `return (selector, ZERO_DELTA, fee | LPFeeLibrary.OVERRIDE_FEE_FLAG)`. Setting the fee per swap, with no
  `updateDynamicLPFee` call in a separate tx, is exactly what an oracle-driven fee needs.
- **v4-core's test utilities (`Deployers`, `deployFreshManagerAndRouters`,
  `deployMintAndApprove2Currencies`, `deployCodeTo` to a flag-shaped address)** got us from nothing to a
  hook swapping in a test in minutes. Most of our tests reuse that setup.
- **`Hooks.validateHookPermissions` in the constructor** fails loudly and early when the address bits and
  the declared permissions disagree, so a wrongly mined address can't deploy and silently skip callbacks.
- **The deployments page has a markdown twin** (`developers.uniswap.org/llms.mdx/...`). It was the easiest
  thing for our tooling (and our AI assistant) to parse. The addresses checked out with `cast code` on all
  four chains we target.
- **Unichain is a good default for a hook that writes oracle updates.** One-second blocks make a
  block-based staleness window map cleanly to wall-clock time. In our fork replay, gas for the deploy and
  seed scripts came to fractions of a cent at current Unichain gas prices.
- **The CREATE2 deployer `0x4e59…956C` exists on every chain we checked**, so one mining routine works
  everywhere.

## Friction we hit

1. **The hook miner lives in v4-periphery, not v4-core.** Our project only vendors v4-core and forge-std,
   so `HookMiner` wasn't available and we wrote our own (about 20 lines in
   `script/DeployParityHook.s.sol`). It would help if v4-core shipped a tiny miner, or if the hook docs
   showed the 10-line version inline. The underlying idea is simple: the low 14 bits
   (`Hooks.ALL_HOOK_MASK`) of the CREATE2 address must equal your flags exactly.
2. **It's easy to mine against the wrong deployer address.** Inside `vm.startBroadcast`, Foundry routes
   `new X{salt: s}()` through `0x4e59…956C`. In a plain test, the same expression deploys from the test
   contract, so a salt mined for one doesn't work for the other. We now call the CREATE2 deployer
   explicitly and assert the returned address. The docs could add a sentence that the `deployer` argument
   must match the context the script is running in.
3. **Forgetting `OVERRIDE_FEE_FLAG` fails silently.** A dynamic-fee pool starts with a stored LP fee of 0.
   If `beforeSwap` returns a fee without the override bit, the swap goes through at the stored fee (0)
   with no revert. A callout box in the dynamic-fee guide ("returned fee is ignored unless the 0x400000 bit
   is set") would prevent this.
4. **Fee units take a moment to absorb.** The LP fee is in hundredths of a bip (`1_000_000` = 100%). Our
   off-chain kernel thought in bps, so we wrote a table to stop ourselves mixing them up. A short "500 =
   0.05% = 5 bps" example next to `MAX_LP_FEE` in the docs would help.
5. **PoolManager wraps hook reverts.** `vm.expectRevert(MyHook.MandatePaused.selector)` doesn't match,
   because the PoolManager wraps hook errors (`CustomRevert.WrappedError`). We fell back to a bare
   `vm.expectRevert()`, which is weaker. A test helper or a documented `expectRevert` pattern for wrapped
   hook errors would let hook authors assert the exact reason.
6. **`via_ir` plus `block.number` in tests confused us.** Testing our staleness window, we stored
   `uint256 updatedAt = block.number;`, called `vm.roll(...)`, and the optimizer re-read `block.number`
   afterwards. Our expected event data was then off by the roll distance. We now read the value back from
   the hook. This is a Foundry/solc issue, not a v4 one, but v4 projects tend to inherit `via_ir = true`,
   so a note in the hook-testing guide would save people an hour.
7. **Old docs URLs redirect twice.** `docs.uniswap.org/contracts/v4/deployments` returns a 301 to
   `developers.uniswap.org/contracts/v4/deployments`, which returns a 303 to an `llms.mdx` path. Browsers
   follow that, but some fetchers and agents stop at a cross-host redirect. Since many hackathon teams build
   with AI tooling, a stable canonical URL (or a `deployments.json` link at the top of every v4 page) would
   help.
8. **Address casing is mixed on the deployments page.** Some addresses are lowercase and some are
   checksummed. Solidity rejects non-checksummed address literals, so we re-checksummed the lowercase ones
   by hand. Publishing checksummed addresses everywhere, or noting that `deployments.json` has them, would
   remove that step.
9. **No test routers are listed for mainnet.** `PoolSwapTest` and `PoolModifyLiquidityTest` are listed for
   testnets only. That's reasonable, but for a mainnet demo pool we had to deploy our own. The production
   path (PositionManager + Universal Router + Permit2 action encoding) is a lot of ceremony for "add some
   liquidity and make one swap" in a hackathon script. A minimal, documented script example for that flow
   would help teams who want a mainnet demo.
10. **Oracle-driven hooks need a staleness story, and there's no reference pattern.** Any hook that trusts
    an off-chain signal has to decide what happens when the signal stops. We chose "charge `MAX_FEE` after
    N blocks". A small reference pattern in the hooks examples (a staleness window plus a fail-safe fee or
    pause) would push hook authors toward safer defaults.

## Suggestions, in priority order

1. Ship a minimal `HookMiner` (or document a 10-line one) in v4-core, with a warning about which deployer
   address to use in scripts vs tests.
2. Add a callout about `OVERRIDE_FEE_FLAG` in the dynamic-fee docs.
3. Document how to assert wrapped hook reverts in Foundry tests.
4. Use checksummed addresses on the deployments page and give it a stable, non-redirecting URL.
5. Add an example for oracle-fed hooks with staleness handling.

## Status at time of writing

The hook, deploy/seed scripts and agent publisher are complete and tested: 15 Foundry tests, plus
TypeScript unit tests for the publisher's rate limiting. We replayed both scripts and the publisher against
a local anvil fork of Unichain mainnet. _Team: update this with the mainnet deployment addresses and tx
hashes once broadcast._
