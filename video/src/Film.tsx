import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile } from "remotion";
import { T, scene, wordAt } from "./timing";
import { P } from "./theme";
import { markOf } from "./ui/Footage";
import { Veto } from "./scenes/Veto";
import { Problem } from "./scenes/Problem";
import { Turn } from "./scenes/Turn";
import { How } from "./scenes/How";
import { Hedera } from "./scenes/Hedera";
import { Ens } from "./scenes/Ens";
import { Trade } from "./scenes/Trade";
import { Sell } from "./scenes/Sell";
import { Proof } from "./scenes/Proof";
import { Uniswap } from "./scenes/Uniswap";
import { Books } from "./scenes/Books";
import { Unique } from "./scenes/Unique";
import { Close } from "./scenes/Close";

const SCENES: Record<string, React.FC> = {
  problem: Problem, hedera: Hedera, turn: Turn, how: How, veto: Veto, ens: Ens, trade: Trade,
  sell: Sell, proof: Proof, uniswap: Uniswap, books: Books, unique: Unique, close: Close,
};

interface Fx { file: string; at: number; vol: number; dur?: number }
/** Every sound has something on screen that makes it. */
function effects(): Fx[] {
  const sc = (id: string) => scene(id).from;
  const w = (id: string, word: string, n = 0) => wordAt(id, word, n);
  const flap = (at: number, v = 0.32): Fx[] => [0, 7, 14].map((d, i) => ({ file: "tick", at: at + d, vol: v - i * 0.04 }));
  const fx: Fx[] = [
    // problem: the two price boards, the arbitrage rows, unchecked agent orders
    ...flap(w("problem", "four") - 4), ...flap(w("problem", "four", 2) - 4),
    ...["take", "gap."].map((x) => ({ file: "denied", at: w("problem", x) + 2, vol: 0.16 })),
    ...[0, 8, 16].map((d) => ({ file: "pop", at: w("problem", "agents") + d, vol: 0.24 })),
    // hedera: message and fee counters, the timestamp stream prints, the payment rows land
    ...flap(w("hedera", "every") - 2), ...flap(w("hedera", "fraction") - 2),
    { file: "print", at: w("hedera", "The") + 2, vol: 0.2 },
    ...["native,", "pay", "call."].map((x) => ({ file: "click", at: w("hedera", x), vol: 0.26 })),
    { file: "coin", at: w("hedera", "pay") + 2, vol: 0.26 },
    // turn: the bars pull level
    { file: "riser", at: sc("turn") - 70, vol: 0.3 },
    { file: "seal", at: w("turn", "Parity") + 4, vol: 0.5 },
    { file: "impact", at: w("turn", "Parity") + 6, vol: 0.32 },
    // how: eight checks land, then the stamp
    ...Array.from({ length: 8 }).map((_, i) => ({ file: "click", at: w("how", "Eight") + 4 + Math.round(((w("how", "decide.") + 8 - w("how", "Eight") - 4) * i) / 7), vol: 0.22 })),
    { file: "stamp", at: w("how", "Hedera.") + 4, vol: 0.55 },
    // veto: the toxicity board, the failed checks, the stamp
    ...flap(w("veto", "ninety-eight") - 6, 0.36),
    ...["checks", "no,"].map((x) => ({ file: "denied", at: w("veto", x) + 2, vol: 0.2 })),
    { file: "stamp", at: w("veto", "nothing") - 2, vol: 0.62 },
    // ens: four limits tick in
    ...["cap,", "ceiling", "pool,", "owner"].map((x) => ({ file: "click", at: w("ens", x), vol: 0.3 })),
    // trade: eight squares go green, approval stamp, the two boards, the cost tag
    ...Array.from({ length: 8 }).map((_, i) => ({ file: "pop", at: w("trade", "every") + i * 3 + 4, vol: 0.18 })),
    { file: "stamp", at: w("trade", "trades") + 4, vol: 0.6 },
    ...flap(w("trade", "hundred") - 4), ...flap(w("trade", "five") - 4),
    { file: "coin", at: w("trade", "cost.") - 4, vol: 0.35 },
    // sell: endpoints list, the 402 rails, connect in the app
    ...[0, 5, 10].map((d) => ({ file: "click", at: w("sell", "sells") + d + 4, vol: 0.2 })),
    ...["USDC", "HBAR,", "x402.", "twice."].map((x) => ({ file: "click", at: w("sell", x), vol: 0.26 })),
    { file: "click", at: w("sell", "HashPack") , vol: 0.4 },
    { file: "ping", at: w("sell", "HashPack") + (markOf("buy", "buy.qr") - markOf("buy", "buy.connect")), vol: 0.22 },
    // proof: the rows check out, the stamp lands
    ...["hash,", "stamped"].map((x) => ({ file: "click", at: w("proof", x), vol: 0.26 })),
    { file: "stamp", at: w("proof", "stamped") - 12, vol: 0.55 },
    // uniswap: score and fee boards, the fee bar climbing, the fail-safe row
    ...flap(w("uniswap", "toxic") - 4), ...flap(w("uniswap", "fee") - 2, 0.36),
    { file: "swoosh_up", at: w("uniswap", "fee") - 4, vol: 0.22 },
    { file: "denied", at: w("uniswap", "falls") - 2, vol: 0.22 },
    { file: "click", at: w("uniswap", "safe."), vol: 0.3 },
    // books: the payment counter, revenue lands
    ...flap(w("books", "twenty") - 4),
    { file: "coin", at: w("books", "cents"), vol: 0.32 },
    // close: the mark settles
    { file: "seal", at: w("close", "Parity.") + 2, vol: 0.45 },
  ];
  return fx.filter((x) => x.at >= 0 && x.at < T.totalFrames);
}

export const Film: React.FC = () => (
  <AbsoluteFill style={{ background: P.page }}>
    {T.scenes.map((s) => {
      const S = SCENES[s.id];
      return S ? (
        <Sequence key={s.id} from={s.from} durationInFrames={s.durationInFrames} name={s.id}>
          <S />
        </Sequence>
      ) : null;
    })}
    {T.scenes.flatMap((s) => s.lines).map((l, i) => (
      <Sequence key={`vo${i}`} from={l.startFrame} durationInFrames={l.durationFrames} name={`vo ${l.text.slice(0, 18)}`}>
        <Audio src={staticFile(l.file)} volume={1} />
      </Sequence>
    ))}
    {effects().map((x, i) => (
      <Sequence key={`fx${i}`} from={x.at} durationInFrames={x.dur ?? 150} name={`fx ${x.file}`}>
        <Audio src={staticFile(`audio/sfx/${x.file}.mp3`)} volume={x.vol} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
