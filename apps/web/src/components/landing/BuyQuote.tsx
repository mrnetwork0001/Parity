"use client";

import { useEffect, useState } from "react";
import { GATEWAY_URL } from "@/lib/config";
import {
  connectWallet,
  disconnectWallet,
  payAndFetch,
  restoredAccount,
  usdcBalance,
  walletPayConfigured,
  type Settlement,
} from "@/lib/walletPay";

interface Quote {
  provider?: string;
  quote?: {
    pair?: string;
    toxicityScore?: number;
    regime?: string;
    maxSafeSlippageBps?: number;
    recommendedSplitCount?: number;
    recommendedDynamicFeeBps?: number;
    estimated24hLvrUsd?: number;
  };
  referencePrice?: number;
  freshness?: { ageMs?: number; liveVenueCheck?: { driftBps?: number } | null };
  verification?: { verifyUrl?: string; hcsAnchor?: { hashscanUrl?: string | null; sequenceNumber?: number } | null };
}

type Step = "idle" | "connecting" | "ready" | "paying" | "done";

const ENDPOINT = `${GATEWAY_URL}/x402/toxicity-quote?pair=HBAR-USDC`;
const HASHSCAN = "https://hashscan.io/mainnet";

/** Buy one live toxicity quote with HashPack: x402 over Hedera, paid in USDC, fee covered by the facilitator. */
export function BuyQuote({ id = "buy" }: { id?: string } = {}) {
  const configured = walletPayConfigured();
  const [step, setStep] = useState<Step>("idle");
  const [account, setAccount] = useState<string | null>(null);
  const [usdc, setUsdc] = useState<number | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`${GATEWAY_URL}/status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        const p = s?.pricing?.pricesUsd?.["toxicity-quote"];
        if (live && typeof p === "number") setPrice(p);
      })
      .catch(() => undefined);
    if (configured) {
      restoredAccount()
        .then((id) => {
          if (live && id) {
            setAccount(id);
            setStep("ready");
          }
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [configured]);

  useEffect(() => {
    if (!account) return;
    usdcBalance(account).then(setUsdc).catch(() => setUsdc(null));
  }, [account, settlement]);

  const connect = async () => {
    setError(null);
    setStep("connecting");
    try {
      setAccount(await connectWallet());
      setStep("ready");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStep("idle");
    }
  };

  const pay = async () => {
    setError(null);
    setStep("paying");
    try {
      const res = await payAndFetch<Quote>(ENDPOINT);
      setQuote(res.data);
      setSettlement(res.settlement);
      setStep("done");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(/reject|denied|cancel/i.test(msg) ? "You declined the payment in HashPack. Nothing was charged." : msg);
      setStep("ready");
    }
  };

  const disconnect = async () => {
    await disconnectWallet();
    setAccount(null);
    setUsdc(null);
    setQuote(null);
    setSettlement(null);
    setStep("idle");
  };

  const priceLabel = price !== null ? `$${price.toFixed(4)}` : "a few cents";
  const short = price !== null && usdc !== null && usdc < price;
  const q = quote?.quote;
  const ageS = quote?.freshness?.ageMs !== undefined ? Math.round(quote.freshness.ageMs / 1000) : null;
  const drift = quote?.freshness?.liveVenueCheck?.driftBps;
  const proofUrl = quote?.verification?.hcsAnchor?.hashscanUrl ?? quote?.verification?.verifyUrl ?? null;

  return (
    <div className="buy" id={id} aria-live="polite">
      <div className="buy__bar">
        <span>Buy a live quote</span>
        <span>{priceLabel} USDC · Hedera mainnet</span>
      </div>

      <div className="buy__body">
        {!configured ? (
          <p className="buy__note">Wallet payments are not switched on for this deployment. Agents can still pay with the x402 client below.</p>
        ) : step === "done" && q ? (
          <>
            <dl className="buy__quote">
              <div>
                <dt>Toxicity</dt>
                <dd>
                  {q.toxicityScore?.toFixed(1)} <small>{q.regime}</small>
                </dd>
              </div>
              <div>
                <dt>Safe slippage</dt>
                <dd>{q.maxSafeSlippageBps} bps</dd>
              </div>
              <div>
                <dt>Split into</dt>
                <dd>{q.recommendedSplitCount} clips</dd>
              </div>
              <div>
                <dt>Dynamic fee</dt>
                <dd>{q.recommendedDynamicFeeBps} bps</dd>
              </div>
            </dl>
            {(ageS !== null || proofUrl) && (
              <p className="buy__note">
                {ageS !== null && <>Scored {ageS}s ago{typeof drift === "number" && <>, venue moved {drift > 0 ? "+" : ""}{drift} bps since</>}. </>}
                {proofUrl && (
                  <a href={proofUrl} target="_blank" rel="noreferrer">
                    Check the decision proof on Hedera
                  </a>
                )}
              </p>
            )}
            {settlement?.success && (
              <p className="buy__note">
                Paid by <code>{settlement.payer}</code>, settled on Hedera.{" "}
                <a href={`${HASHSCAN}/transaction/${encodeURIComponent(settlement.transaction)}`} target="_blank" rel="noreferrer">
                  View the payment on HashScan
                </a>
              </p>
            )}
            <div className="cta-row">
              <button className="btn btn--primary" type="button" onClick={pay}>
                Buy another
              </button>
              <button className="btn btn--quiet" type="button" onClick={disconnect}>
                Disconnect
              </button>
            </div>
          </>
        ) : (
          <>
            <ol className="buy__steps">
              <li className={account ? "is-done" : ""}>
                <span>1</span> Connect HashPack {account && <code>{account}</code>}
              </li>
              <li className={step === "paying" ? "is-active" : ""}>
                <span>2</span> Approve {priceLabel} in USDC. Network fee is covered for you
              </li>
              <li>
                <span>3</span> Get the score, safe slippage and split count for HBAR/USDC
              </li>
            </ol>
            {account && usdc !== null && (
              <p className={`buy__note${short ? " is-warn" : ""}`}>
                {short ? `This account holds ${usdc.toFixed(4)} USDC: top it up to buy.` : `Balance: ${usdc.toFixed(4)} USDC`}
              </p>
            )}
            {account && usdc === null && <p className="buy__note is-warn">This account holds no USDC (token 0.0.456858) yet.</p>}
            <div className="cta-row">
              {!account ? (
                <button className="btn btn--primary" type="button" onClick={connect} disabled={step === "connecting"}>
                  {step === "connecting" ? "Waiting for HashPack..." : "Connect HashPack"}
                </button>
              ) : (
                <>
                  <button className="btn btn--primary" type="button" onClick={pay} disabled={step === "paying" || short || usdc === null}>
                    {step === "paying" ? "Approve in HashPack..." : `Pay ${priceLabel} and get the quote`}
                  </button>
                  <button className="btn btn--quiet" type="button" onClick={disconnect}>
                    Disconnect
                  </button>
                </>
              )}
            </div>
          </>
        )}
        {error && <p className="buy__note is-error">{error}</p>}
      </div>
    </div>
  );
}
