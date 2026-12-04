"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Mark } from "@/components/brand/Mark";
import { DOCS_URL } from "@/lib/config";

/** `bar: false` keeps a section out of the desktop bar (it is still in the drawer). */
export const SECTIONS: Array<{ href: string; n: string; label: string; bar?: boolean }> = [
  { href: "#uses", n: "01", label: "What it is for", bar: false },
  { href: "#stack", n: "Stack", label: "Built on", bar: false },
  { href: "#how", n: "02", label: "How it works" },
  { href: "#features", n: "03", label: "Features" },
  { href: "#agents", n: "04", label: "For agents" },
  { href: "#economics", n: "05", label: "Economics", bar: false },
  { href: "#guardrails", n: "06", label: "Guardrails", bar: false },
  { href: "#start", n: "07", label: "Get started", bar: false },
];

function Brand() {
  return (
    <Link className="wordmark" href="/" aria-label="Parity, back to top">
      <Mark className="wordmark__mark" size={24} />
      <span className="wordmark__name">Parity</span>
    </Link>
  );
}

export function LandingNav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  const burger = useRef<HTMLButtonElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    burger.current?.focus();
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Marks the section in view in the bar.
  useEffect(() => {
    const els = SECTIONS.map((s) => document.querySelector(s.href)).filter((e): e is Element => Boolean(e));
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setCurrent(`#${e.target.id}`);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("menu-open", open);
    if (!open) return;
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const mq = matchMedia("(min-width: 1001px)");
    const onWide = () => mq.matches && setOpen(false);
    window.addEventListener("keydown", onKey);
    mq.addEventListener("change", onWide);
    return () => {
      window.removeEventListener("keydown", onKey);
      mq.removeEventListener("change", onWide);
      document.documentElement.classList.remove("menu-open");
    };
  }, [open, close]);

  return (
    <>
      <header className="nav" data-scrolled={scrolled ? "" : undefined}>
        <div className="nav__inner page">
          <Brand />
          <nav className="nav__links" aria-label="Sections">
            {SECTIONS.filter((s) => s.bar !== false).map((s) => (
              <a key={s.href} href={s.href} aria-current={current === s.href ? "true" : undefined}>
                {s.label}
              </a>
            ))}
            <Link className="nav__docs" href={DOCS_URL}>
              Docs
            </Link>
          </nav>
          <button
            ref={burger}
            type="button"
            className={`burger ${open ? "is-open" : ""}`}
            aria-expanded={open}
            aria-controls="mnav"
            aria-label="Open the menu"
            onClick={() => setOpen(true)}
          >
            <span />
            <span />
            <span />
          </button>
        </div>
      </header>

      {/* Phone and tablet menu (up to 1000 px): a drawer from the left. */}
      <button type="button" className={`mnav-backdrop ${open ? "is-open" : ""}`} aria-hidden="true" tabIndex={-1} onClick={close} />
      <div className={`mnav ${open ? "is-open" : ""}`} id="mnav" role="dialog" aria-modal="true" aria-label="Menu" aria-hidden={!open} inert={!open}>
        <div className="mnav__head">
          <Brand />
          <button ref={closeBtn} type="button" className="mnav__close" onClick={close}>
            Close
          </button>
        </div>
        <nav className="mnav__links" aria-label="Sections">
          {SECTIONS.map((s) => (
            <a key={s.href} href={s.href} onClick={() => setOpen(false)}>
              <span className="mnav__n">{s.n}</span>
              {s.label}
            </a>
          ))}
          <Link href={DOCS_URL} onClick={() => setOpen(false)}>
            <span className="mnav__n">Docs</span>
            Documentation
          </Link>
        </nav>
        <div className="mnav__foot">
          <Link className="btn btn--primary" href="/app" onClick={() => setOpen(false)}>
            Launch app
          </Link>
        </div>
      </div>
    </>
  );
}
