import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame } from "remotion";
import { P, mono, sans, serif } from "../theme";
import { clamp } from "./motion";

/**
 * Parity's film kit. Two grounds (Parity's near-black and its bone) that cut on the word, one short
 * sentence per shot, plain product panels, and Parity orange only where the decisive thing happens.
 */
export type Mode = "dark" | "light";
export const ON = (m: Mode) =>
  m === "dark"
    ? { bg: P.page, fg: P.strong, dim: P.muted, faint: P.faint, panel: P.raised, line: P.line, neg: P.negative, pos: P.positive, acc: P.accent }
    : { bg: P.paper, fg: P.paperInk, dim: P.paperDim, faint: "#8a8375", panel: P.paperRaised, line: P.paperLine, neg: P.negativeOnPaper, pos: P.positiveOnPaper, acc: P.accentOnPaper };

const out = (t: number) => 1 - Math.pow(1 - t, 4);
export const ease = (f: number, a: number, d = 18) => interpolate(f, [a, a + d], [0, 1], { ...clamp, easing: out });
export const springAt = (f: number, at: number, damping = 16, stiffness = 140) => spring({ frame: f - at, fps: 30, config: { damping, stiffness, mass: 0.8 } });

/** A shot: shown for local frames [from, to). Hard cut. */
export const Shot: React.FC<{ from: number; to?: number; mode: Mode; children: React.ReactNode; shake?: number[] }> = ({ from, to, mode, children, shake }) => {
  const f = useCurrentFrame();
  if (f < from || (to != null && f >= to)) return null;
  const j = shakeAt(f, shake);
  return (
    <AbsoluteFill style={{ background: ON(mode).bg, color: ON(mode).fg, fontFamily: sans, overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: j.x || j.y ? `translate(${j.x}px, ${j.y}px)` : undefined }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

function mixColor(a: string, b: string, t: number) {
  const h = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const [x, y] = [h(a), h(b)];
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`;
}

/** One sentence. Words arrive dim and fill to ink as they are spoken (`times` = local frame per word). */
export const Line: React.FC<{ text: string; at: number; every?: number; times?: number[]; mode: Mode; size?: number; x?: number | "center"; y: number; width?: number; accent?: Record<string, string>; italic?: string[]; align?: "left" | "center"; weight?: number }> = ({ text, at, every = 4, times, mode, size = 56, x = "center", y, width = 1500, accent = {}, italic = [], align, weight = 300 }) => {
  const f = useCurrentFrame();
  const c = ON(mode);
  const words = text.split(" ");
  const center = x === "center";
  const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9$%.'-]/g, "").replace(/\.$/, "");
  const acc = Object.fromEntries(Object.entries(accent).map(([k, v]) => [norm(k), v]));
  const ital = new Set(italic.map(norm));
  return (
    <div style={{ position: "absolute", left: center ? (1920 - width) / 2 : x, top: y, width, textAlign: align ?? (center ? "center" : "left"), fontFamily: sans, fontWeight: weight, fontSize: size, letterSpacing: "-0.03em", lineHeight: 1.14 }}>
      {words.map((w, i) => {
        const t = times?.[i] ?? at + i * every;
        const p = ease(f, t - 6, 10);
        const fill = ease(f, t, 8);
        const a = acc[norm(w)];
        const it = ital.has(norm(w));
        return (
          <span key={i} style={{ display: "inline-block", marginRight: "0.25em", opacity: p, transform: `translateY(${(1 - p) * 10}px)`, color: fill < 1 ? mixColor(c.faint, a ?? c.fg, fill) : a ?? c.fg, fontFamily: it ? serif : undefined, fontStyle: it ? "italic" : undefined, fontWeight: it ? 400 : undefined, fontSize: it ? "1.12em" : undefined }}>{w}</span>
        );
      })}
    </div>
  );
};

/** Small mono label. */
export const Meta: React.FC<{ children: React.ReactNode; mode: Mode; style?: React.CSSProperties }> = ({ children, mode, style }) => (
  <span style={{ fontFamily: mono, fontSize: 18, letterSpacing: "0.02em", color: ON(mode).dim, ...style }}>{children}</span>
);

/** Mono eyebrow in caps, as on the site's section labels. */
export const Eyebrow: React.FC<{ children: React.ReactNode; mode: Mode; style?: React.CSSProperties; dot?: string }> = ({ children, mode, style, dot }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 12, fontFamily: mono, fontSize: 16, letterSpacing: "0.16em", textTransform: "uppercase", color: ON(mode).dim, ...style }}>
    {dot ? <span style={{ width: 9, height: 9, background: dot }} /> : null}
    {children}
  </div>
);

/** A plain panel, like a product window: header, optional progress, rows. Square corners, as on the site. */
export const Panel: React.FC<{ mode: Mode; x: number; y: number; w: number; at: number; title: React.ReactNode; icon?: React.ReactNode; meta?: React.ReactNode; progress?: number; children?: React.ReactNode; h?: number; accent?: boolean }> = ({ mode, x, y, w, at, title, icon, meta, progress, children, h, accent }) => {
  const f = useCurrentFrame();
  const c = ON(mode);
  const p = springAt(f, at, 18, 160);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, minHeight: h, background: c.panel, boxShadow: `0 0 0 1px ${accent ? c.acc : c.line}${mode === "light" ? ", 0 30px 60px rgba(0,0,0,0.06)" : ""}`, opacity: Math.min(1, p * 1.5), transform: `translateY(${(1 - p) * 24}px) scale(${0.97 + 0.03 * p})`, padding: "26px 30px 22px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        {icon}
        <div style={{ fontSize: 26, fontWeight: 400, letterSpacing: "-0.015em", color: c.fg, flex: 1 }}>{title}</div>
        {meta ? <Meta mode={mode}>{meta}</Meta> : null}
      </div>
      {progress != null ? (
        <div style={{ marginTop: 18, height: 4, background: mode === "dark" ? P.lineFaint : "#ddd6c7" }}>
          <div style={{ height: 4, width: `${progress * 100}%`, background: c.fg }} />
        </div>
      ) : null}
      <div style={{ marginTop: 8 }}>{children}</div>
    </div>
  );
};

export type RowState = "ok" | "no" | "wait" | "warn" | "none";
/** A checklist row: state icon, label, value on the right. Appears at `at`, state lands at `done`. */
export const Row: React.FC<{ mode: Mode; at: number; done?: number; state?: RowState; label: React.ReactNode; value?: React.ReactNode; strong?: boolean; size?: number }> = ({ mode, at, done, state = "ok", label, value, strong, size = 22 }) => {
  const f = useCurrentFrame();
  const c = ON(mode);
  const p = ease(f, at - 4, 12);
  const d = done ?? at + 10;
  const s: RowState = f >= d ? state : "wait";
  const spin = (f * 12) % 360;
  const col = s === "ok" ? c.pos : s === "no" ? c.neg : s === "warn" ? c.acc : c.dim;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "12px 0", borderTop: `1px solid ${mode === "dark" ? P.lineFaint : "#e2dbcc"}`, opacity: p, transform: `translateY(${(1 - p) * 8}px)` }}>
      <div style={{ width: 24, height: 24, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {s === "wait" ? (
          <svg width={22} height={22} viewBox="0 0 24 24" style={{ transform: `rotate(${spin}deg)` }}><circle cx={12} cy={12} r={9} fill="none" stroke={c.dim} strokeWidth={2.2} strokeDasharray="38 60" strokeLinecap="round" /></svg>
        ) : s === "none" ? <span style={{ width: 8, height: 8, background: c.dim }} /> : (
          <svg width={24} height={24} viewBox="0 0 26 26" style={{ transform: `scale(${0.6 + 0.4 * ease(f, d, 8)})` }}>
            {s === "ok" ? <path d="M6.5 13.5l4.4 4.2L19.8 8.6" stroke={col} strokeWidth={2.6} fill="none" strokeLinecap="square" /> : null}
            {s === "no" ? <path d="M7.5 7.5l11 11M18.5 7.5l-11 11" stroke={col} strokeWidth={2.6} strokeLinecap="square" /> : null}
            {s === "warn" ? <rect x={7} y={7} width={12} height={12} fill={col} /> : null}
          </svg>
        )}
      </div>
      <div style={{ flex: 1, fontSize: size, color: strong ? c.fg : mixColor(c.dim, c.fg, 0.7) }}>{label}</div>
      {value != null ? <div style={{ fontFamily: mono, fontSize: size - 3, color: f >= d ? (s === "ok" || s === "none" ? c.fg : col) : c.dim }}>{value}</div> : null}
    </div>
  );
};

/** Split-flap counter. Each character flips through to its target. */
export const Flap: React.FC<{ value: string; at: number; mode: Mode; size?: number; x: number | "center"; y: number; stagger?: number; spinFrames?: number; hot?: boolean }> = ({ value, at, mode, size = 96, x, y, stagger = 2, spinFrames = 18, hot }) => {
  const f = useCurrentFrame();
  const chars = value.split("");
  const cw = size * 0.7, chH = size * 1.12, g = size * 0.07;
  const width = chars.reduce((n, ch) => n + (/[0-9A-Z]/.test(ch) ? cw + g : size * 0.32 + g), 0);
  const left = x === "center" ? (1920 - width) / 2 : x;
  const tileBg = hot ? P.accent : mode === "dark" ? P.bone : P.ink;
  const tileFg = hot ? P.ink : mode === "dark" ? P.ink : P.bone;
  return (
    <div style={{ position: "absolute", left, top: y, height: chH, display: "flex", alignItems: "center" }}>
      {chars.map((ch, i) => {
        const isTile = /[0-9A-Z]/.test(ch);
        const t0 = at + i * stagger;
        const settled = f >= t0 + spinFrames;
        const pool = /[0-9]/.test(ch) ? "0123456789" : "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        const shown = f < t0 ? (isTile ? pool[0] : ch) : settled ? ch : isTile ? pool[Math.floor((f - t0) * 1.6 + i * 3) % pool.length] : ch;
        const flip = isTile && f >= t0 && !settled ? ((f - t0) % 3) / 3 : 0;
        return isTile ? (
          <div key={i} style={{ position: "relative", width: cw, height: chH, marginRight: g, background: tileBg, color: tileFg, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: mono, fontWeight: 500, fontSize: size * 0.8, opacity: ease(f, at - 8 + i * stagger, 10), overflow: "hidden" }}>
            <span style={{ transform: `scaleY(${1 - flip * 0.6})` }}>{shown}</span>
            <div style={{ position: "absolute", left: 0, right: 0, top: "50%", height: Math.max(1, size * 0.022), background: "rgba(0,0,0,0.18)" }} />
          </div>
        ) : (
          <div key={i} style={{ width: size * 0.32, marginRight: g, textAlign: "center", fontFamily: mono, fontSize: size * 0.8, color: ON(mode).fg, opacity: ease(f, at + i * stagger, 10) }}>{ch}</div>
        );
      })}
    </div>
  );
};

/** Frame-shake offset for impacts at the given local frames: a short, decaying jolt. */
export const shakeAt = (f: number, ats: number[] = []) => {
  let x = 0, y = 0;
  for (const at of ats) {
    const t = f - at;
    if (t < 0 || t > 9) continue;
    const amp = 7 * Math.pow(1 - t / 9, 2);
    x += Math.sin(t * 2.9 + 0.6) * amp;
    y += Math.cos(t * 3.4) * amp * 0.8;
  }
  return { x, y };
};

const seedOf = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7);

/**
 * A desk stamp seen from above: rubber pad, turned wooden block and knob, and a cast shadow that tightens as it
 * falls. It accelerates into the paper, squashes on contact, holds, and lifts away to leave a rough ink print
 * (displaced edges, speckle and uneven pressure, as real rubber leaves it). `at` is the frame of contact.
 */
export const StampPress: React.FC<{ at: number; text: string; color: string; x: number; y: number; size?: number; rot?: number; mode?: Mode }> = ({ at, text, color, x, y, size = 54, rot = -7, mode = "light" }) => {
  const f = useCurrentFrame();
  const id = `ink${seedOf(text + at + x)}`;
  const seed = seedOf(text);
  const W = Math.round(text.length * size * 0.72 + size * 1.3), H = Math.round(size * 1.75);
  const b = Math.max(3, size * 0.09);
  const t = f - at;
  // height above the paper, 1 = high, 0 = touching
  const hIn = interpolate(t, [-16, 0], [1, 0], { ...clamp, easing: (u) => u * u * u });
  const hOut = interpolate(t, [5, 19], [0, 1], { ...clamp, easing: (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2) });
  const h = t < 0 ? hIn : t < 5 ? 0 : hOut;
  const squash = t >= 0 && t < 2 ? 0.965 : t >= 2 && t < 5 ? 0.985 : 1;
  const dx = t < 0 ? 240 * h : 280 * h, dy = t < 0 ? -280 * h : -320 * h;
  const sc = (1 + 0.6 * h) * squash;
  const show = t >= -18 && t < 20;
  const op = t < 0 ? interpolate(t, [-18, -13], [0, 1], clamp) : interpolate(t, [13, 19], [1, 0], clamp);
  const inkOp = t < 0 ? 0 : interpolate(t, [0, 14], [1, 0.9], clamp);
  const dark = mode === "dark";
  const knob = Math.min(H * 0.92, W * 0.36);
  return (
    <div style={{ position: "absolute", left: x - W / 2, top: y - H / 2, width: W, height: H }}>
      <svg width={W} height={H} style={{ position: "absolute", inset: 0, overflow: "visible", transform: `rotate(${rot}deg)`, opacity: inkOp }}>
        <defs>
          <filter id={id} x="-6%" y="-10%" width="112%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves={2} seed={seed} result="warp" />
            <feDisplacementMap in="SourceGraphic" in2="warp" scale={size * 0.07} xChannelSelector="R" yChannelSelector="G" result="rough" />
            <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves={3} seed={seed + 3} result="grain" />
            <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -3.4 0 0 0 2.95" result="speck" />
            <feComposite in="rough" in2="speck" operator="in" result="specked" />
            <feTurbulence type="fractalNoise" baseFrequency="0.011" numOctaves={1} seed={seed + 9} result="blot" />
            <feColorMatrix in="blot" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -1.6 0 0 0 1.75" result="press" />
            <feComposite in="specked" in2="press" operator="in" />
          </filter>
        </defs>
        <g filter={`url(#${id})`}>
          <rect x={b / 2} y={b / 2} width={W - b} height={H - b} fill="none" stroke={color} strokeWidth={b} />
          <rect x={b * 2} y={b * 2} width={W - b * 4} height={H - b * 4} fill="none" stroke={color} strokeWidth={Math.max(1.5, b * 0.35)} />
          <text x={W / 2 + size * 0.06} y={H / 2 + size * 0.04} textAnchor="middle" dominantBaseline="central" fill={color} style={{ fontFamily: mono, fontWeight: 600, fontSize: size, letterSpacing: "0.12em" }}>{text}</text>
        </g>
      </svg>
      {show ? (
        <>
          {/* cast shadow: tight and dark on contact, wide and soft when high */}
          <div style={{ position: "absolute", inset: 0, transform: `translate(${dx + 18 + h * 70}px, ${dy + 26 + h * 110}px) rotate(${rot + 4 * h}deg) scale(${sc * 0.98})`, background: dark ? "rgba(0,0,0,0.75)" : "rgba(40,30,20,0.42)", filter: `blur(${6 + h * 26}px)`, opacity: op * (1 - h * 0.45) }} />
          <div style={{ position: "absolute", inset: 0, transform: `translate(${dx}px, ${dy}px) rotate(${rot + 4 * h}deg) scale(${sc})`, opacity: op }}>
            {/* rubber pad, inked rim showing */}
            <div style={{ position: "absolute", inset: 0, background: "#1b1916", boxShadow: `inset 0 0 0 ${Math.max(2, b * 0.6)}px ${color}` }} />
            {/* wooden block with a bevel and grain */}
            <div style={{ position: "absolute", inset: size * 0.14, background: `repeating-linear-gradient(${92}deg, rgba(60,30,10,0.10) 0 2px, rgba(0,0,0,0) 2px 9px), linear-gradient(160deg, #c8904f 0%, #a8692f 48%, #87501f 100%)`, boxShadow: "inset 2px 2px 0 rgba(255,235,200,0.35), inset -4px -6px 12px rgba(40,20,5,0.45), 0 3px 0 #5e3612" }} />
            {/* turned knob */}
            <div style={{ position: "absolute", left: W / 2 - knob * 0.62, top: H / 2 - knob * 0.62, width: knob * 1.24, height: knob * 1.24, borderRadius: "50%", background: "radial-gradient(circle at 50% 50%, #6d3f18 0 58%, #8d5424 70%, #5a3210 100%)", boxShadow: "0 6px 14px rgba(30,15,5,0.5)" }} />
            <div style={{ position: "absolute", left: W / 2 - knob / 2, top: H / 2 - knob / 2, width: knob, height: knob, borderRadius: "50%", background: "radial-gradient(circle at 36% 30%, #f2c68e 0%, #c98b4a 28%, #9a5c27 62%, #6a3a15 100%)", boxShadow: "0 10px 22px rgba(30,15,5,0.55), inset -6px -10px 18px rgba(40,18,4,0.45)" }} />
          </div>
        </>
      ) : null}
    </div>
  );
};

/** A logo in a neutral square tile. */
export const Tile: React.FC<{ src: string; size?: number; mode: Mode; style?: React.CSSProperties; logoH?: number; bg?: string }> = ({ src, size = 84, mode, style, logoH, bg }) => (
  <div style={{ width: size, height: size, background: bg ?? (mode === "dark" ? P.raised : "#ffffff"), boxShadow: `0 0 0 1px ${mode === "dark" ? P.line : P.paperLine}`, display: "flex", alignItems: "center", justifyContent: "center", ...style }}>
    <Img src={staticFile(src)} style={{ height: logoH ?? size * 0.52, width: "auto", maxWidth: size * 0.74, objectFit: "contain" }} />
  </div>
);

/** Pill: a short mono tag. */
export const Pill: React.FC<{ mode: Mode; children: React.ReactNode; style?: React.CSSProperties; hot?: boolean }> = ({ mode, children, style, hot }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "8px 16px", fontFamily: mono, fontSize: 18, background: hot ? P.accent : mode === "dark" ? P.raised : "#ffffff", color: hot ? P.ink : ON(mode).fg, boxShadow: hot ? "none" : `0 0 0 1px ${mode === "dark" ? P.line : P.paperLine}`, ...style }}>{children}</span>
);

/**
 * The character: Parity's mark. A drafted frame holding two bars; the upper (bone) bar is the pool price,
 * the lower (orange) bar is the fair reference price. `drift` pushes the pool bar off level (a mispriced pool);
 * at drift 0 the bars sit level and the mark is the logo.
 */
export const Mark: React.FC<{ x: number; y: number; w: number; mode: Mode; drift?: number; at?: number; frame?: number; hot?: number }> = ({ x, y, w, mode, drift = 0, at = -100, frame = 1, hot = 1 }) => {
  const f = useCurrentFrame();
  const h = (w * 14) / 22;
  const k = w / 22;
  const p = springAt(f, at, 15, 130);
  const breathe = Math.sin(f / 18) * Math.min(1, Math.abs(drift)) * k * 0.15;
  const fg = mode === "dark" ? P.strong : P.paperInk;
  const ref = mixColor(mode === "dark" ? P.lineStrong : "#bdb5a5", P.accent, hot);
  return (
    <svg width={w + 8} height={h + 8} viewBox={`-4 -4 ${w + 8} ${h + 8}`} style={{ position: "absolute", left: x - w / 2 - 4, top: y - h / 2 - 4, overflow: "visible", opacity: Math.min(1, p * 1.4), transform: `scale(${0.85 + 0.15 * p})` }}>
      <rect x={0.5 * k} y={0.5 * k} width={21 * k} height={13 * k} fill="none" stroke={fg} strokeWidth={k} opacity={frame} />
      <rect x={4 * k + drift * k * 2.2} y={3.5 * k - drift * k * 1.4 + breathe} width={14 * k} height={2 * k} fill={fg} />
      <rect x={4 * k} y={8.5 * k} width={14 * k} height={2 * k} fill={ref} />
    </svg>
  );
};

/** The wordmark: the mark and "Parity", as in the site header. */
export const Wordmark: React.FC<{ x: number; y: number; size: number; mode: Mode; opacity?: number }> = ({ x, y, size, mode, opacity = 1 }) => {
  const fg = mode === "dark" ? P.strong : P.paperInk;
  const k = size / 22;
  return (
    <div style={{ position: "absolute", left: x, top: y, display: "flex", alignItems: "center", gap: size * 0.42, opacity }}>
      <svg width={size} height={(size * 14) / 22} viewBox="0 0 22 14">
        <rect x={0.5} y={0.5} width={21} height={13} fill="none" stroke={fg} strokeWidth={1} />
        <rect x={4} y={3.5} width={14} height={2} fill={fg} />
        <rect x={4} y={8.5} width={14} height={2} fill={P.accent} />
      </svg>
      <span style={{ fontFamily: sans, fontWeight: 400, fontSize: size * 0.7, letterSpacing: "-0.03em", color: fg }}>Parity</span>
      {k ? null : null}
    </div>
  );
};

/** A screen that settles: pulls back from a slight 3D tilt, then floats. */
export const Settle: React.FC<{ at?: number; children: React.ReactNode; rot?: number; style?: React.CSSProperties }> = ({ at = 0, children, rot = 10, style }) => {
  const f = useCurrentFrame();
  const p = ease(f, at, 34);
  const float = Math.sin((f - at) / 45) * 0.6;
  return (
    <div style={{ position: "absolute", inset: 0, perspective: 2600, ...style }}>
      <div style={{ position: "absolute", inset: 0, transform: `rotateY(${(1 - p) * -rot + float * 0.6}deg) rotateX(${(1 - p) * 6 + float * 0.3}deg) scale(${0.9 + 0.1 * p})`, transformOrigin: "50% 50%", opacity: Math.min(1, p * 2) }}>{children}</div>
    </div>
  );
};

export const Hash: React.FC<{ h: string; a?: number; b?: number }> = ({ h, a = 10, b = 6 }) => <>{h.length > a + b + 1 ? `${h.slice(0, a)}…${h.slice(-b)}` : h}</>;
