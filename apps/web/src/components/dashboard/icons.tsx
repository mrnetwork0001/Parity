/**
 * Line icons for the console, drawn the way Glint draws its own: a 20 px grid, a 1.5 px stroke,
 * no fills. Inline SVG only.
 */

const PATHS = {
  overview: "M3 4.5h14v11H3z M3 9h14 M9.5 9v6.5",
  today: "M3.5 5h13v11.5h-13z M3.5 8.5h13 M7 3v3.5 M13 3v3.5 M7 12h2.5",
  market: "M2.5 15.5h15 M4 12.5l3.5-4 3 2.5 5.5-6.5 M13 4.5h3v3",
  decisions: "M10 2.8 16 5v4.6c0 3.6-2.4 6.3-6 7.6-3.6-1.3-6-4-6-7.6V5z M7.4 10l1.9 1.9 3.4-3.7",
  track: "M3 16.5h14 M5 16.5V11 M8.5 16.5V8 M12 16.5V9.5 M15.5 16.5V5",
  hcs: "M4 5.5h12 M4 10h12 M4 14.5h12 M2 5.5h.2 M2 10h.2 M2 14.5h.2",
  guarantees: "M5 2.8h10v14.4l-2-1.3-1.5 1.3-1.5-1.3-1.5 1.3-1.5-1.3-2 1.3z M7.5 7h5 M7.5 10h5 M7.5 13h2.5",
  economics: "M10 3v14 M13.5 6c-.5-1.3-1.9-2-3.5-2-2 0-3.5 1-3.5 2.6 0 3.6 7.2 2.1 7.2 5.8 0 1.6-1.6 2.6-3.7 2.6-1.8 0-3.2-.8-3.7-2.2",
  identity: "M3.5 5.5h13v9h-13z M7 11.5c.4-1.2 1.3-1.8 2.3-1.8s1.9.6 2.3 1.8 M9.3 9a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8z M13 8h1.5 M13 10.5h1.5",
  hook: "M10 2.5v8.5a3.5 3.5 0 1 1-7 0v-1 M10 2.5h-2 M10 2.5h2 M17 9.5l-3 3 3 3",
  agent: "M3.5 4h13v5h-13z M3.5 11h13v5h-13z M6.2 6.5h.2 M6.2 13.5h.2",
  more: "M4.5 10h.2 M9.9 10h.2 M15.3 10h.2",
  "panel-close": "M3 4h14v12H3z M7.5 4v12 M13.5 8l-2 2 2 2",
  "panel-open": "M3 4h14v12H3z M7.5 4v12 M11.5 8l2 2-2 2",
  home: "M3.5 9 10 3.5 16.5 9 M5 8v8.5h10V8 M8.5 16.5v-4.5h3v4.5",
  docs: "M4 3.5h9.5A2.5 2.5 0 0 1 16 6v10.5H6.5A2.5 2.5 0 0 1 4 14z M4 14a2.5 2.5 0 0 1 2.5-2.5H16 M7.5 7h5",
  card: "M6.5 3.5 3 10l3.5 6.5 M13.5 3.5 17 10l-3.5 6.5 M11.5 5l-3 10",
  gateway: "M3 10a7 7 0 1 0 14 0 7 7 0 0 0-14 0z M3 10h14 M10 3c2 2 2.8 4.3 2.8 7s-.8 5-2.8 7c-2-2-2.8-4.3-2.8-7S8 5 10 3z",
  retry: "M15.5 6.5A6 6 0 1 0 16 11 M15.5 3v3.5H12",
  arrow: "M4 10h11 M11 6l4 4-4 4",
  chevron: "M8 5.5 12.5 10 8 14.5",
  terminal: "M3 4h14v12H3z M6 8l2.5 2L6 12 M10 12.5h4",
  pause: "M6.5 4.5v11 M13.5 4.5v11",
  alert: "M10 3.5 17.5 16h-15z M10 8.5v3.6 M10 14.1v.2",
  check: "M4.5 10.5 8 14l7.5-8",
  external: "M8 4H4v12h12v-4 M11 3h6v6 M17 3l-8 8",
  wallet: "M3.5 6.5h12a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-12z M3.5 6.5 12.5 3.5v3 M13.5 11.5h.2",
  close: "M5 5l10 10 M15 5 5 15",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "", size = 20 }: { name: IconName; className?: string; size?: number }) {
  return (
    <svg
      className={`ico${className ? ` ${className}` : ""}`}
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
