import { loadFont as loadSans } from "@remotion/google-fonts/Geist";
import { loadFont as loadMono } from "@remotion/google-fonts/IBMPlexMono";
import { loadFont as loadSerif } from "@remotion/google-fonts/InstrumentSerif";

/** Parity's three families, as on parity.mrnetwork.tech: Geist, IBM Plex Mono, Instrument Serif italic (one accent word). */
export const sans = loadSans("normal", { weights: ["300", "400", "500"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] }).fontFamily;
export const serif = loadSerif("italic", { weights: ["400"], subsets: ["latin"] }).fontFamily;

/** Parity's tokens, from apps/web/src/styles/foundation.css. */
export const P = {
  page: "#0c0b09",
  raised: "#14120f",
  sunken: "#080706",
  bone: "#ece6d9",
  strong: "#f1ece1",
  body: "#c9c3b6",
  muted: "#9a9488",
  faint: "#878175",
  ink: "#0c0b09",
  line: "#2a2723",
  lineFaint: "#1b1916",
  lineStrong: "#4a453d",
  accent: "#f26a2e",
  accentDim: "#8a3d1c",
  positive: "#6fcf97",
  negative: "#f0705f",
  // light ground (bone), for alternating shots
  paper: "#ece6d9",
  paperRaised: "#f6f2e9",
  paperLine: "#d6cfbf",
  paperInk: "#0c0b09",
  paperDim: "#5f594e",
  negativeOnPaper: "#c2412f",
  positiveOnPaper: "#2f7a4c",
  accentOnPaper: "#c4501c",
};
