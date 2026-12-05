"use client";

import { useEffect, useRef, useState } from "react";
import { BuyQuote } from "../landing/BuyQuote";
import { BUY_EVENT } from "@/lib/buyEvents";
import { Icon } from "./icons";

/**
 * The console's "Buy a live quote" overlay. Opened by openBuy() from the sidebar or the top bar.
 * Not a native <dialog>: the top layer would cover WalletConnect's QR modal, which must stay above it.
 */
export function BuyOverlay() {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const show = () => {
      returnTo.current = document.activeElement as HTMLElement | null;
      setOpen(true);
    };
    window.addEventListener(BUY_EVENT, show);
    return () => window.removeEventListener(BUY_EVENT, show);
  }, []);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // Leave Escape to WalletConnect while its own modal is open.
      if (e.key === "Escape" && !document.querySelector("wcm-modal")?.shadowRoot?.querySelector(".wcm-active")) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open) returnTo.current?.focus?.();
  }, [open]);

  if (!open) return null;
  return (
    <div className="buy-overlay" role="dialog" aria-modal="true" aria-label="Buy a live quote" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="buy-overlay__card">
        <button ref={closeRef} type="button" className="buy-overlay__close" onClick={() => setOpen(false)} aria-label="Close">
          <Icon name="close" size={16} />
        </button>
        <BuyQuote id="buy-console" />
      </div>
    </div>
  );
}
