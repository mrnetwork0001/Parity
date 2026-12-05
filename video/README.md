# Parity demo film

A 2:53 film made in Remotion, with a Nigerian male narrator (ElevenLabs voice "Ola"), an original score and real footage of the live app.

## What is real

Every figure on screen comes from the data that the read-only scripts saved: `data/onchain.json`, `data/status.json` and `data/hcs_window.json`. All of it was read from mainnet on 2026-12-05 at about 18:35 UTC.

- **The veto (open):** HCS decision #137 on topic 0.0.10977368 at 14:25:17 UTC. Toxicity was 98.09, the regime was TOXIC, the pool price was $0.044739 against a reference of $0.045437, and two checks failed: POSITIVE_EV_GATE and TREASURY_SURVIVAL.
- **The trade:** the SELL_HBAR swap on SaucerSwap V2 at 16:51:53 UTC, tx `0.0.10977343@1796489505.632112037`. It sold 111.80 HBAR for 4.997 USDC. Its execution record is HCS #227, with a cost of 6.37 bps.
- **The record:** 238 decision records on topic 0.0.10977368. The pnl topic (0.0.10977369) and the track topic (0.0.10977370) hold their message counts as read.
- **The proof:** decision #273 has hash `e2fc2aca…aed22a`. Running sha256 over the published payload gives the same value, and HCS message #273 carries it too.
- **The mandate:** the ENS text records on desk.parity-vault.eth: a $20 cap, a 60 bps slippage ceiling, one allowed pool, and a kill switch held by the owner. The agent is ERC-8004 agent 56852.
- **The hook:** ParityLvrShieldHook at 0x8F28…6080 on Unichain. The score is 46, which gives a fee of 4870 (500 + 95 × score). If the score goes stale, the fee becomes the 1.00% maximum (`StaleOracleFailSafe`).
- **The books:** 23 paid quotes from the outside account 0.0.10978412, settled by Blocky402. Revenue is $0.45 against $0.20 of on-chain cost. The 2 builder payments are excluded and never counted as revenue.
- **The footage:** headless Chrome recordings of parity.mrnetwork.tech, HashScan and Uniscan. The HashPack scene opens the real buy overlay and shows the WalletConnect QR, but no wallet is paired and nothing is signed on camera.
- **Illustrations:** two panels in the Problem scene ("How liquidity providers lose" and "Agent orders") are explanatory. Both are labelled "illustration" on screen.

## Build it

```
npm i
node scripts/onchain.mjs          # read-only: mirror node, Etherscan, Uniscan
node scripts/capture.mjs          # read-only: records footage
node scripts/encode.mjs
node scripts/voiceover.mjs && node scripts/timing.mjs
node scripts/music.mjs && node scripts/sfx.mjs
npm run draft                     # half scale
npm run render4k && npm run finish && npm run 1080p
npm run poster
```

The scripts read the ElevenLabs key from `~/.config/elevenlabs/.env`. The key is never stored in this repo.
