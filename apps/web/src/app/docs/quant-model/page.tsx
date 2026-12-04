import type { Metadata } from "next";
import { C, Callout, DocArticle, H2, H3, P, Pre, Table, UL } from "@/components/docs/prose";
import { RANGE_CANDIDATES_TICKS } from "@/components/docs/facts";

export const metadata: Metadata = { title: "The quant model" };

export default function QuantModel() {
  return (
    <DocArticle
      href="/docs/quant-model"
      title={
        <>
          Pricing the <em>arbitrage</em> tax
        </>
      }
      lead={
        <>
          <strong>
            The quant model in <C>packages/quant-kernel/src/microstructure.ts</C> turns market data into a toxicity
            score, a regime and an EV-ranked range plan, built on the Milionis et al. (2022) result that a constant-product
            LP loses σ²/8 of pool value per unit time to arbitrageurs.
          </strong>{" "}
          That loss is called LVR, loss-versus-rebalancing. Parity stays out of the pool whenever the fee yield is below
          it.
        </>
      }
    >
      <H2 id="inputs">Inputs</H2>
      <P>
        Each input is a field of <C>MarketSnapshot</C>, filled by <C>collectMarketContext</C> in{" "}
        <C>apps/agent/src/feeds.ts</C> with a provenance label you can see in <C>/status</C>.
      </P>
      <Table
        head={["Field", "Source", "If unavailable"]}
        minWidth={38}
        rows={[
          [<C key="a">saucerSwapPrice</C>, "SaucerSwap V2 pool mid from sqrtPriceX96", "The cycle stops: no price, no decision"],
          [<C key="b">referencePrice</C>, "Median of Kraken last close and CoinGecko", "Falls back to the pool mid"],
          [<C key="c">recentLogReturns</C>, "Kraken HBARUSD 5-minute closes, last 24 hours (288 returns)", "Empty: volatility uses a 25% prior"],
          [<C key="d">orderFlowImbalance</C>, "Kraken 5-minute signed volume, last hour (12 candles)", "0"],
          [<C key="e">projected24hFeeAprBps</C>, "24h volume × fee tier / TVL × 365, from SaucerSwap hourly data", "0, so the desk will not LP"],
          [<C key="f">positionNotionalUsd</C>, "Desk HBAR and USDC from the Mirror Node, at the pool mid", "0 when no operator account is set"],
          [<C key="g">bonzoCollateralUsd</C>, "Not integrated", "Always 0"],
          [<C key="h">estimatedGasUsd</C>, "A fixed $0.05 per swap", "n/a"],
        ]}
      />

      <H2 id="volatility">EWMA volatility</H2>
      <P>
        <C>computeEwmaVolatilityPct</C> is the RiskMetrics estimator with λ = 0.94. The variance starts at the first
        squared return and each later return updates it as λ·var + (1 − λ)·r². It is annualised with the number of
        sampling periods in a year, which for 5-minute samples is 105,120. With no returns at all it returns 25%.
      </P>

      <H2 id="toxicity">Toxicity score and regime</H2>
      <P>
        <C>scorePoolToxicity</C> adds three capped parts into a score from 0 to 100:
      </P>
      <Pre title="scorePoolToxicity" lang="ts">{`
volatility  = min(40, vol% / 150 × 40)          // 150% annualised fills it
skew        = min(35, crossVenueSkewBps / 80 × 35)  // |pool − reference| / reference
flow        = min(25, |orderFlowImbalance| × 25)
score       = volatility + skew + flow`}</Pre>
      <P>
        Order-flow imbalance is the volume-weighted tick rule: the sum of sign(return) × volume over the sum of volume,
        so it runs from −1 to 1 and a value near ±1 means one-sided flow. The regime is <C>TOXIC</C> from 65,{" "}
        <C>ELEVATED</C> from 35, and <C>CALM</C> below that.
      </P>
      <Table
        head={["Quote field", "Formula", "Range"]}
        minWidth={34}
        rows={[
          [<C key="a">recommendedDynamicFeeBps</C>, "5 + score / 100 × 95, rounded (the hook's curve)", "5 to 100 bps"],
          [<C key="b">maxSafeSlippageBps</C>, "15 + 0.45 × score, rounded", "15 to 75 bps"],
          [<C key="c">recommendedSplitCount</C>, "4 if score ≥ 65, 2 if ≥ 35, else 1", "1, 2 or 4"],
          [<C key="d">recommendedTickHalfWidth</C>, "The width with the best net EV (below)", "60 to 3840 ticks"],
        ]}
      />

      <H2 id="lvr">LVR and the LP edge</H2>
      <P>
        With σ the annualised volatility, the daily LVR rate is σ² / 365 / 8 and the daily fee rate is the fee APR / 365.
        The plan reports the difference as <C>lpEdgeDailyPct</C>. When it is zero or negative, providing liquidity loses
        to arbitrageurs and the plan says so in its rationale: &quot;providing liquidity loses to arbitrageurs, stay
        out&quot;.
      </P>
      <P>
        <C>estimatePositionLvrUsd</C> estimates the current position&apos;s 24-hour LVR as the streaming part, σ²/365/8 ×
        notional × concentration × P(in range), plus a one-off part for a standing price gap d between the pool and the
        reference, d²/8 × notional × concentration. It is 0 when the position is out of range.
      </P>

      <H2 id="ranges">The range optimiser</H2>
      <P>
        <C>evaluateRangeCandidates</C> scores {RANGE_CANDIDATES_TICKS.length} symmetric half-widths, all multiples of
        SaucerSwap&apos;s 60-tick spacing: {RANGE_CANDIDATES_TICKS.join(", ")} ticks. For a half-width w:
      </P>
      <Pre title="evaluateRangeCandidates" lang="ts">{`
r             = 1.0001^w
concentration = min(400, 1 / (1 − r^−½))         // vs a full-range position
P(in range)   = 2·Φ(w·ln 1.0001 / σ_day) − 1      // driftless, over 24 h
fees          = notional × feeDaily × concentration × P
lvr           = notional × lvrDaily × concentration × P
churn         = (1 − P) × (gas + notional × 0.5 × maxSafeSlippage)
netEV         = fees − lvr − churn`}</Pre>
      <P>
        Concentration multiplies fees and LVR alike, so a narrower range only wins if fees beat LVR to begin with and
        the extra churn of falling out of range does not eat the gain.
      </P>

      <H2 id="plan">From plan to action</H2>
      <P>
        <C>buildRebalancePlan</C> picks one of three actions, in this order:
      </P>
      <UL>
        <li>
          <strong>DELTA_HEDGE</strong> when the inventory is at least 12% off 50/50, the regime is TOXIC or the LP edge
          is not positive, and the value of hedging beats its friction. The value is the one-day 95% value at risk
          removed (size × σ_day × 1.645) at a 50% weight. The swap is half the imbalance.
        </li>
        <li>
          <strong>HOLD</strong> (stay out) when the LP edge is zero or negative.
        </li>
        <li>
          <strong>REBALANCE_RANGE</strong> when the best width beats the current one by more than the friction (gas plus
          a quarter of the notional at the safe slippage, or half if out of range), and the position is out of range,
          the inventory is off 50/50, or the regime is not TOXIC. Otherwise <strong>HOLD</strong>.
        </li>
      </UL>
      <H3>What a rebalance does today</H3>
      <P>
        The executor swaps the inventory toward the 50/50 value split a symmetric range needs. The chosen range is kept
        as a target in the agent&apos;s memory; no SaucerSwap position NFT is minted.
      </P>
      <Callout kind="honest" title="An inventory desk, not an LP position manager">
        Parity does not yet mint, collect or burn SaucerSwap V2 position NFTs, so it earns no LP fees itself. The range
        is a model target, and the trades move inventory, not liquidity. Minting positions is the first roadmap item.
      </Callout>
    </DocArticle>
  );
}
