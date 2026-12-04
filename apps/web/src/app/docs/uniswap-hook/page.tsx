import type { Metadata } from "next";
import { C, Callout, DocArticle, H2, H3, P, Pre, Table, UL } from "@/components/docs/prose";
import { POOL_MANAGERS } from "@/components/docs/facts";

export const metadata: Metadata = { title: "Uniswap v4 LVR Shield" };

const fee = (score: number) => 500 + 95 * score;

export default function UniswapHook() {
  return (
    <DocArticle
      href="/docs/uniswap-hook"
      title={
        <>
          A fee that <em>follows</em> the toxicity score
        </>
      }
      lead={
        <>
          <strong>
            <C>ParityLvrShieldHook</C> is a Uniswap v4 dynamic-fee hook that charges 5 bps when Parity scores the flow as
            calm and up to 100 bps when it is toxic, reverts swaps while the mandate is paused, and charges the maximum
            fee if the agent stops reporting.
          </strong>{" "}
          The contract is <C>contracts/uniswap-v4/src/ParityLvrShieldHook.sol</C>; the agent drives it from{" "}
          <C>apps/agent/src/hookOracle.ts</C>.
        </>
      }
    >
      <H2 id="curve">The fee curve</H2>
      <P>
        v4 LP fees are in hundredths of a bip, so 1,000,000 is 100% and 500 is 5 bps. The hook uses{" "}
        <C>fee = BASE_FEE + score × MAX_TOXICITY_SLOPE</C> with <C>BASE_FEE = 500</C> and{" "}
        <C>MAX_TOXICITY_SLOPE = 95</C>, which is the same curve the quant kernel reports as{" "}
        <C>recommendedDynamicFeeBps</C>.
      </P>
      <Table
        head={["State", "LP fee", "In bps"]}
        minWidth={26}
        rows={[
          ...[0, 10, 50, 90, 100].map((s) => [`Score ${s}`, <C key={s}>{fee(s).toLocaleString("en-US")}</C>, `${fee(s) / 100} bps`]),
          ["Oracle stale", <C key="st">10,000 (MAX_FEE)</C>, "100 bps"],
          ["paused == true", "Swap reverts with MandatePaused", "n/a"],
        ]}
      />
      <P>
        <C>beforeSwap</C> returns <C>fee | LPFeeLibrary.OVERRIDE_FEE_FLAG</C>, so the fee applies to that swap only
        and no separate <C>updateDynamicLPFee</C> call is needed. <C>beforeInitialize</C> rejects pools that were not
        created with the dynamic-fee flag. Those two callbacks are the only permissions, checked against the address
        bits in the constructor.
      </P>

      <H2 id="staleness">Staleness fail-safe</H2>
      <P>
        Every <C>setToxicityOracle</C> call records <C>lastUpdatedBlock</C>. When more than <C>maxStalenessBlocks</C>{" "}
        blocks pass without one, <C>beforeSwap</C> charges <C>MAX_FEE</C> and emits <C>StaleOracleFailSafe</C>. The
        deploy script defaults the window to about 30 minutes: 1800 blocks on Unichain, 150 on Ethereum and Sepolia.
        If the agent crashes in a volatile market, LPs are not left charging 5 bps to arbitrageurs.
      </P>
      <UL>
        <li>
          <C>currentFee()</C> is what a swap would pay in this block, including the fail-safe.
        </li>
        <li>
          <C>previewDynamicFee()</C> is the curve for the stored score only, ignoring staleness.
        </li>
        <li>
          <C>isStale()</C> says which one applies.
        </li>
      </UL>

      <H2 id="access">Who can do what</H2>
      <Table
        head={["Function", "Caller"]}
        minWidth={26}
        rows={[
          [<C key="a">setToxicityOracle(score, paused)</C>, "guardianOracle (the agent) or owner"],
          [<><C>setGuardianOracle</C>, <C>setMaxStalenessBlocks</C>, <C>transferOwnership</C></>, "owner only"],
          [<><C>beforeInitialize</C>, <C>beforeSwap</C></>, "the PoolManager only"],
        ]}
      />

      <H2 id="publisher">How the agent drives it</H2>
      <P>
        <C>HookOraclePublisher.maybePublish(score, paused)</C> runs every cycle. It rounds the score to an integer from 0
        to 100 and sends <C>setToxicityOracle</C> only when the score moved by at least <C>HOOK_MIN_SCORE_DELTA</C>{" "}
        (default 5), the pause flag flipped, or <C>HOOK_HEARTBEAT_MS</C> (default 600000, ten minutes) passed since the
        last write. The pause flag is true whenever the ENS mandate is inactive or revoked. The result (published,
        skipped, disabled or error, with the transaction hash and explorer link) is in <C>hook</C> on{" "}
        <C>GET /status</C>.
      </P>
      <Table
        head={["Chain", "Chain id", "Official PoolManager"]}
        minWidth={36}
        rows={POOL_MANAGERS.map((p) => [
          `${p.chain}${p.note ? ` (${p.note})` : ""}`,
          String(p.id),
          <C key={p.id}>{p.address}</C>,
        ])}
      />
      <P>
        The publisher needs <C>UNISWAP_V4_HOOK_ADDRESS</C> and <C>HOOK_ORACLE_PRIVATE_KEY</C> (the hook&apos;s{" "}
        <C>guardianOracle</C> or owner); without them it reports <C>disabled</C> and sends nothing.{" "}
        <C>HOOK_CHAIN_ID</C> defaults to 130, and <C>HOOK_RPC_URL</C> is optional for the four chains above.
      </P>

      <H2 id="deploy">Deploying</H2>
      <H3>1. Mine and deploy the hook</H3>
      <P>
        <C>script/DeployParityHook.s.sol</C> mines a CREATE2 salt so the hook address has exactly the{" "}
        <C>BEFORE_INITIALIZE</C> and <C>BEFORE_SWAP</C> bits in its low 14 bits, and deploys through the CREATE2
        deployer <C>0x4e59b44847b379578588920cA78FbF26c0B4956C</C>. It needs <C>HOOK_OWNER</C> and{" "}
        <C>HOOK_ORACLE</C>, and on chains 1 and 130 it refuses to run without <C>CONFIRM_MAINNET=true</C>.
      </P>
      <H3>2. Seed a demo pool</H3>
      <P>
        <C>script/SeedParityPool.s.sol</C> deploys two mock tokens, <C>pHBAR</C> and <C>pUSDC</C>, and v4-core&apos;s
        test routers, initialises a dynamic-fee pool wired to the hook, adds liquidity from −600 to 600 ticks, can push
        a demo score, and makes one swap so a <C>SwapShielded</C> event appears on-chain.
      </P>
      <Pre title="contracts/uniswap-v4 · Unichain mainnet" lang="bash">{`
cd contracts/uniswap-v4
forge build && forge test -vv

CONFIRM_MAINNET=true forge script script/DeployParityHook.s.sol:DeployParityHook \\
  --rpc-url https://mainnet.unichain.org --private-key $DEPLOYER_PRIVATE_KEY --broadcast

CONFIRM_MAINNET=true HOOK_ADDRESS=0x<hook> DEMO_TOXICITY_SCORE=40 \\
forge script script/SeedParityPool.s.sol:SeedParityPool \\
  --rpc-url https://mainnet.unichain.org --private-key $DEPLOYER_PRIVATE_KEY --broadcast`}</Pre>

      <Callout kind="honest" title="Not deployed yet">
        <p>
          The contract has 15 Foundry tests (<C>pnpm test:contracts</C>) and the publisher has unit tests in{" "}
          <C>apps/agent/test/hookOracle.test.ts</C>, but the deployed-addresses table in{" "}
          <C>contracts/uniswap-v4/README.md</C> is still empty: there is no live hook, pool id or demo swap to link to. The seeded pool uses mock tokens with no value; it is a public
          demo of the hook on the real PoolManager, not real liquidity.
        </p>
      </Callout>
    </DocArticle>
  );
}
