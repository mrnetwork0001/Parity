"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Wordmark } from "@/components/brand/Mark";
import { GATEWAY_URL } from "@/lib/config";
import { DOC_GROUPS, normalizePath } from "./nav";

const REPO_URL = process.env.NEXT_PUBLIC_REPO_URL || null;

interface TopLink {
  label: string;
  href: string;
  external?: boolean;
}

const TOP_LINKS: TopLink[] = [
  { label: "App", href: "/app" },
  { label: "Home", href: "/" },
  { label: "Agent card", href: `${GATEWAY_URL}/ucp.json`, external: true },
  { label: "API", href: "/docs/api" },
  ...(REPO_URL ? [{ label: "GitHub", href: REPO_URL, external: true }] : []),
];

function TopLinkItem({ link, active, onClick }: { link: TopLink; active: boolean; onClick?: () => void }) {
  if (link.external) {
    return (
      <a href={link.href} target="_blank" rel="noreferrer" onClick={onClick}>
        {link.label}
      </a>
    );
  }
  return (
    <Link href={link.href} aria-current={active ? "page" : undefined} onClick={onClick}>
      {link.label}
    </Link>
  );
}

function NavGroups({ pathname, onNavigate, idPrefix }: { pathname: string; onNavigate?: () => void; idPrefix: string }) {
  return (
    <>
      {DOC_GROUPS.map((g) => {
        const id = `${idPrefix}-${g.label.toLowerCase().replace(/[^a-z]+/g, "-")}`;
        return (
          <div key={g.label} className="docs-nav__group">
            <p className="docs-nav__label" id={id}>
              {g.label}
            </p>
            <ul className="docs-nav__list" aria-labelledby={id}>
              {g.items.map((d) => {
                const active = pathname === d.href;
                return (
                  <li key={d.href}>
                    <Link
                      href={d.href}
                      className="docs-nav__link"
                      aria-current={active ? "page" : undefined}
                      onClick={onNavigate}
                    >
                      {d.title}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </>
  );
}

export function DocsShell({ children }: { children: ReactNode }) {
  const pathname = normalizePath(usePathname());
  const [open, setOpen] = useState(false);
  const burgerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  const close = useCallback(() => setOpen(false), []);

  // Close on navigation.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Esc closes; the page under the drawer does not scroll; focus moves in and back out.
  useEffect(() => {
    const root = document.documentElement;
    if (open) {
      wasOpen.current = true;
      const prev = root.style.overflow;
      root.style.overflow = "hidden";
      closeRef.current?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") setOpen(false);
      };
      window.addEventListener("keydown", onKey);
      return () => {
        window.removeEventListener("keydown", onKey);
        root.style.overflow = prev;
      };
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      burgerRef.current?.focus();
    }
    return undefined;
  }, [open]);

  // Leaving the mobile breakpoint with the drawer open would leave the page locked.
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 901px)");
    const onChange = () => {
      if (mq.matches) setOpen(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return (
    <div className="docs">
      <a className="skip-link" href="#docs-main">
        Skip to content
      </a>

      <header className="docs-bar">
        <div className="docs-bar__inner">
          <Link href="/" className="docs-bar__brand" aria-label="Parity home">
            <Wordmark className="docs-wordmark" size={24} />
          </Link>
          <span className="docs-bar__rule" aria-hidden="true" />
          <Link href="/docs" className="docs-bar__section">
            Docs
          </Link>

          <nav className="docs-bar__links" aria-label="Elsewhere">
            {TOP_LINKS.map((l) => (
              <TopLinkItem key={l.label} link={l} active={!l.external && pathname === l.href} />
            ))}
          </nav>

          <button
            ref={burgerRef}
            type="button"
            className={`docs-burger${open ? " is-open" : ""}`}
            aria-label="Open the docs menu"
            aria-expanded={open}
            aria-controls="docs-drawer"
            onClick={() => setOpen(true)}
          >
            <span />
            <span />
            <span />
          </button>
        </div>
      </header>

      <div
        className={`docs-backdrop${open ? " is-open" : ""}`}
        aria-hidden="true"
        onClick={close}
      />
      <div
        id="docs-drawer"
        className={`docs-drawer${open ? " is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Docs menu"
        inert={!open}
      >
        <div className="docs-drawer__head">
          <Link href="/" className="docs-bar__brand" onClick={close}>
            <Wordmark className="docs-wordmark" size={22} />
          </Link>
          <button ref={closeRef} type="button" className="docs-drawer__close" onClick={close}>
            Close
          </button>
        </div>
        <nav className="docs-drawer__nav" aria-label="Docs">
          <NavGroups pathname={pathname} onNavigate={close} idPrefix="drawer" />
          <div className="docs-nav__group">
            <p className="docs-nav__label">Elsewhere</p>
            <ul className="docs-nav__list docs-nav__list--plain">
              {TOP_LINKS.filter((l) => l.href !== "/docs/api").map((l) => (
                <li key={l.label}>
                  {l.external ? (
                    <a className="docs-nav__link" href={l.href} target="_blank" rel="noreferrer" onClick={close}>
                      {l.label}
                    </a>
                  ) : (
                    <Link className="docs-nav__link" href={l.href} onClick={close}>
                      {l.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </nav>
        <div className="docs-drawer__foot">
          <Link href="/app" className="btn btn--primary" onClick={close}>
            Open app
          </Link>
        </div>
      </div>

      <div className="docs-frame">
        <aside className="docs-side" aria-label="Docs navigation">
          <nav>
            <NavGroups pathname={pathname} idPrefix="side" />
          </nav>
        </aside>
        <main id="docs-main" className="docs-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
