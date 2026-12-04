/**
 * The Parity mark, drawn in the same line language as the rest of the system: a drafted
 * frame holding two bars. The upper bar is the pool price, the lower (accent) bar is the
 * fair reference price; the desk exists to keep them level.
 */
export function Mark({ className = "mark", size = 22 }: { className?: string; size?: number }) {
  return (
    <svg className={className} viewBox="0 0 22 14" width={size} height={(size * 14) / 22} aria-hidden="true" focusable="false">
      <rect className="mark__frame" x="0.5" y="0.5" width="21" height="13" />
      <rect className="mark__bar" x="4" y="3.5" width="14" height="2" />
      <rect className="mark__bar mark__bar--hot" x="4" y="8.5" width="14" height="2" />
    </svg>
  );
}

export function Wordmark({ className = "", size = 24 }: { className?: string; size?: number }) {
  return (
    <span className={`wordmark ${className}`}>
      <Mark className="wordmark__mark" size={size} />
      <span className="wordmark__name">Parity</span>
    </span>
  );
}
