"use client";

import { useState } from "react";
import { GATEWAY_URL } from "@/lib/config";

/** The one line a user hands to their own AI agent. /llms.txt carries the rest. */
export const AGENT_PROMPT = `Read ${GATEWAY_URL}/llms.txt and use Parity as my risk check: before any HBAR/USDC swap on Hedera, buy a toxicity quote, do not trade if the regime is TOXIC, keep slippage within its safe limit, and verify its proof on Hedera. Spend at most $0.10 per call and tell me what it said.`;

/** Hero button: copies the agent prompt to the clipboard. */
export function FeedAgent() {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(AGENT_PROMPT);
      ok = true;
    } catch {
      // Older browsers and unfocused pages: copy through a hidden textarea.
      const ta = document.createElement("textarea");
      ta.value = AGENT_PROMPT;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      ta.remove();
    }
    setState(ok ? "copied" : "failed");
    setTimeout(() => setState("idle"), 2600);
  };
  return (
    <button type="button" className="btn btn--quiet" onClick={copy} aria-live="polite" title="Copies a one-line prompt for Claude, ChatGPT or any agent">
      {state === "copied" ? "Copied. Paste it to your agent" : state === "failed" ? "Copy failed: see For agents" : "Feed your AI agent"}
    </button>
  );
}
