"use client";

import { useEffect } from "react";

/** Blocks that rise in as they scroll into view, staggered within their parent. */
const REVEAL = [
  ".cell",
  ".plate",
  ".int__cell",
  ".int__track",
  ".ladder li",
  ".facts li",
  ".checks li",
  ".kv > div",
  ".endpoints li",
  ".footer__grid > *",
  ".hero .cta-row",
  ".hero__note",
].join(",");

/** Surfaces that carry a light following the pointer. */
const SPOT = ".cell, .plate, .int__cell, .int__track";

/**
 * The landing page's motion layer. Everything here is decoration on top of a page that already reads
 * without it: it only runs when reduced motion is not requested, and it adds classes and custom
 * properties rather than moving content around.
 *
 *  - .m-on on the root turns the CSS motion on.
 *  - Section heads and blocks get .is-seen when they enter the viewport (blocks get --rv-i for stagger).
 *  - --mx / --my on a hovered surface place a soft accent light under the pointer.
 *  - --tilt-x / --tilt-y on the hero memo lean it toward the pointer.
 *  - --scroll on the root (0..1) drives the progress hairline under the nav.
 *  - --hx / --hy on the hero light up the drafting grid around the pointer.
 *  - The primary buttons lean a few pixels toward the pointer.
 */
export function Motion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".lp");
    if (!root || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    root.classList.add("m-on");

    // --- reveal on scroll
    const heads = Array.from(root.querySelectorAll<HTMLElement>(".sec__head"));
    const blocks = Array.from(root.querySelectorAll<HTMLElement>(REVEAL)).filter((el) => !el.closest(".mnav, .hero__fig"));
    for (const el of blocks) {
      const sibs = el.parentElement ? Array.from(el.parentElement.children) : [];
      el.style.setProperty("--rv-i", String(Math.min(sibs.indexOf(el), 8)));
      el.classList.add("rv");
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("is-seen");
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    heads.forEach((h) => io.observe(h));
    blocks.forEach((b) => io.observe(b));
    // Failsafe: never leave anything hidden.
    const failsafe = setTimeout(() => [...heads, ...blocks].forEach((h) => h.classList.add("is-seen")), 8000);

    // --- pointer light, memo tilt, magnetic buttons (fine pointers only)
    const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
    let raf = 0;
    let last: PointerEvent | null = null;
    let lit: HTMLElement | null = null;
    let leaned: HTMLElement | null = null;
    const memo = root.querySelector<HTMLElement>(".hero__fig");
    const hero = root.querySelector<HTMLElement>(".hero");

    const frame = () => {
      raf = 0;
      const e = last;
      if (!e) return;
      const t = e.target instanceof Element ? e.target : null;

      const spot = t?.closest<HTMLElement>(SPOT) ?? null;
      if (lit && lit !== spot) lit.classList.remove("is-lit");
      if (spot) {
        const r = spot.getBoundingClientRect();
        spot.style.setProperty("--mx", `${e.clientX - r.left}px`);
        spot.style.setProperty("--my", `${e.clientY - r.top}px`);
        spot.classList.add("is-lit");
      }
      lit = spot;

      if (memo) {
        const r = memo.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        const x = inside ? ((e.clientX - r.left) / r.width - 0.5) * 2 : 0;
        const y = inside ? ((e.clientY - r.top) / r.height - 0.5) * 2 : 0;
        memo.style.setProperty("--tilt-x", x.toFixed(3));
        memo.style.setProperty("--tilt-y", y.toFixed(3));
        memo.classList.toggle("is-held", inside);
      }

      if (hero) {
        const r = hero.getBoundingClientRect();
        const over = e.clientY >= r.top && e.clientY <= r.bottom;
        hero.classList.toggle("is-aimed", over);
        if (over) {
          hero.style.setProperty("--hx", `${e.clientX - r.left}px`);
          hero.style.setProperty("--hy", `${e.clientY - r.top}px`);
        }
      }

      const btn = t?.closest<HTMLElement>(".btn--primary") ?? null;
      if (leaned && leaned !== btn) leaned.style.removeProperty("--lean");
      if (btn) {
        const r = btn.getBoundingClientRect();
        const dx = ((e.clientX - r.left) / r.width - 0.5) * 6;
        const dy = ((e.clientY - r.top) / r.height - 0.5) * 4;
        btn.style.setProperty("--lean", `${dx.toFixed(1)}px ${dy.toFixed(1)}px`);
      }
      leaned = btn;
    };
    const onMove = (e: PointerEvent) => {
      last = e;
      if (!raf) raf = requestAnimationFrame(frame);
    };
    const onLeave = () => {
      lit?.classList.remove("is-lit");
      leaned?.style.removeProperty("--lean");
      memo?.classList.remove("is-held");
      hero?.classList.remove("is-aimed");
      memo?.style.setProperty("--tilt-x", "0");
      memo?.style.setProperty("--tilt-y", "0");
      lit = leaned = null;
    };
    if (fine) {
      root.addEventListener("pointermove", onMove, { passive: true });
      root.addEventListener("pointerleave", onLeave);
    }

    // --- scroll progress
    let sraf = 0;
    const onScroll = () => {
      if (sraf) return;
      sraf = requestAnimationFrame(() => {
        sraf = 0;
        const max = document.documentElement.scrollHeight - innerHeight;
        root.style.setProperty("--scroll", max > 0 ? Math.min(1, scrollY / max).toFixed(4) : "0");
      });
    };
    onScroll();
    addEventListener("scroll", onScroll, { passive: true });

    return () => {
      io.disconnect();
      clearTimeout(failsafe);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(sraf);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      removeEventListener("scroll", onScroll);
      root.classList.remove("m-on");
    };
  }, []);
  return null;
}
