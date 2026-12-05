"use client";

import { useState } from "react";
import { GATEWAY_URL } from "@/lib/config";
import { AGENT_PROMPT } from "./FeedAgent";

const SNIPPETS = [
  {
    id: "prompt",
    label: "Tell your agent",
    lang: "text",
    note: "The one-line way in. Paste this into Claude, ChatGPT or any agent that can browse and pay over x402. /llms.txt tells it what to call, how to pay and how to check the answer.",
    code: AGENT_PROMPT,
  },
  {
    id: "card",
    label: "Agent card",
    lang: "bash",
    note: "Free. Identity, audit topics, live x402 prices, guarantee policy and track record in one UCP card. /agent.json is the ERC-8004 registration file.",
    code: `PARITY=${GATEWAY_URL}

curl -s $PARITY/ucp.json | jq '{
  identity, auditTopics, trackRecord,
  endpoints: .x402.endpoints
}'

# Probe a paid route: the 402 challenge says what to pay. It also names the current
# quote (x-parity-quote-id, valid-until): if you already hold that id, don't pay again.
curl -si "$PARITY/x402/toxicity-quote?pair=HBAR-USDC" | grep -i 'payment-required\|x-parity-quote'`,
  },
  {
    id: "x402",
    label: "x402 call",
    lang: "ts",
    note: "Pay per call in USDC or HBAR on Hedera (Blocky402 settles and pays the fee), or USDC on Base. The client retries with a signed payment automatically; add an Idempotency-Key and a retry is never charged twice.",
    code: `import { x402Client } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { createClientHederaSigner, PrivateKey } from "@x402/hedera";

const network = "hedera:mainnet";
const signer = createClientHederaSigner(ACCOUNT_ID, PrivateKey.fromStringDer(KEY), { network });
// To pay in HBAR, allow-list it: stock clients only allow Hedera USDC by default.
// new x402Client().setSpendControls({ allowedAssets: [{ network, asset: "0.0.0", maxAmountPerPayment: "200000000" }] })
const pay = wrapFetchWithPayment(fetch, new x402Client().register(network, new ExactHederaScheme(signer)));

// Pre-trade clearance with a slippage guarantee
const res = await pay(\`\${PARITY}/x402/protected-execute\`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ side: "SELL_HBAR", amountIn: 500, maxSlippageBps: 40 }),
});
const { cleared, reasons, guarantee, recommendedSplitCount } = await res.json();
const clearanceId = res.headers.get("x-parity-clearance-id");`,
  },
  {
    id: "plugin",
    label: "Agent Kit plugin",
    lang: "ts",
    note: "One line for any Hedera Agent Kit agent. The plugin handles x402 payment and guarantee claims.",
    code: `import { createParityPlugin } from "@parity/hedera-agent-kit-plugin";

const parity = createParityPlugin({
  gatewayUrl: PARITY,
  // Pay with the account that signs your swaps: the guarantee covers only that payer.
  payer: { accountId: HEDERA_ACCOUNT_ID, privateKey: HEDERA_PRIVATE_KEY },
});

// Add it to the plugins of any Agent Kit configuration (ToolDiscovery-based toolkits)
const configuration = {
  plugins: [saucerSwapPlugin, parity],
  context: { accountId: HEDERA_ACCOUNT_ID, mode: AgentMode.AUTONOMOUS },
};

// Tools exposed to your LLM:
//   parity_check_swap_safety    pre-trade clearance + slippage guarantee
//   parity_get_toxicity_quote   toxicity score, regime, max safe slippage
//   parity_claim_guarantee      refund if a cleared swap slipped too far`,
  },
  {
    id: "claim",
    label: "Claim refund",
    lang: "bash",
    note: "If your cleared swap slipped more than guaranteed, the gateway checks it on the Mirror Node and refunds the fee in USDC.",
    code: `curl -s -X POST $PARITY/guarantee/claim \\
  -H 'content-type: application/json' \\
  -d '{
    "clearanceId": "<x-parity-clearance-id>",
    "transactionId": "0.0.1234@1733300000.000000000"
  }'
# → { "status": "REFUNDED" | "HONORED" | "REJECTED", "reason", "realizedSlippageBps", "refundTx" }`,
  },
] as const;

export function AgentSnippets() {
  const [tab, setTab] = useState<(typeof SNIPPETS)[number]["id"]>("prompt");
  const [copied, setCopied] = useState(false);
  const cur = SNIPPETS.find((s) => s.id === tab) ?? SNIPPETS[0];
  const idx = SNIPPETS.findIndex((s) => s.id === cur.id);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cur.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const n = (idx + (e.key === "ArrowRight" ? 1 : -1) + SNIPPETS.length) % SNIPPETS.length;
    const next = SNIPPETS[n];
    if (!next) return;
    setTab(next.id);
    document.getElementById(`snip-tab-${next.id}`)?.focus();
  };

  return (
    <div className="plate">
      <p className="plate__bar">
        <span>
          <b>Integrate</b>
          <i>·</i>Five ways in
        </span>
        <span>No keys, no accounts</span>
      </p>
      <div className="code__tabs" role="tablist" aria-label="Integration examples" onKeyDown={onKey}>
        {SNIPPETS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            id={`snip-tab-${s.id}`}
            aria-selected={tab === s.id}
            aria-controls="snip-panel"
            tabIndex={tab === s.id ? 0 : -1}
            className="code__tab"
            onClick={() => setTab(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div id="snip-panel" role="tabpanel" aria-labelledby={`snip-tab-${cur.id}`}>
        <p className="code__note">{cur.note}</p>
        <pre className="code__pre" tabIndex={0} aria-label={`${cur.label} example, ${cur.lang}`} style={cur.lang === "text" ? { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } : undefined}>
          <code>{cur.code}</code>
        </pre>
      </div>
      <p className="code__foot">
        <span>{cur.lang}</span>
        <button type="button" className="code__copy" onClick={copy} aria-live="polite">
          {copied ? "Copied" : "Copy"}
        </button>
      </p>
    </div>
  );
}
