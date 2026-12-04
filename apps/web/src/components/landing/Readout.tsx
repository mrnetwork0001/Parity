import type { Frame } from "./frames";

/**
 * The black readout plate: a header, up to four body lines and a footer, in the phosphor levels.
 * `stamp` changes whenever the frame should be written in again (the remount replays the type-in).
 */
export function Readout({ frame, className = "", stamp, label }: { frame: Frame; className?: string; stamp?: string | number; label?: string }) {
  const text = [frame.hdr.join("  "), ...frame.lines.map((l) => l.t), frame.ftr.join("  ")].join(". ");
  return (
    <div className={`rd is-in ${className}`} role="img" aria-roledescription="readout" aria-label={label ?? text}>
      <div className="rd__screen" key={stamp ?? frame.id} aria-hidden="true">
        <div className="rd__hdr">
          <span>{frame.hdr[0]}</span>
          <span>{frame.hdr[1]}</span>
        </div>
        <div className="rd__body">
          {frame.lines.map((l, i) => (
            <div key={i} className={`rd__line l${l.l ?? 4}`}>
              {l.t}
            </div>
          ))}
        </div>
        <div className="rd__ftr">
          <span>{frame.ftr[0]}</span>
          <span>{frame.ftr[1]}</span>
        </div>
      </div>
    </div>
  );
}

/** Two lines of a frame at a fixed readable size, for cells and stacked lists. */
export function Strip({ lines }: { lines: Array<{ t: string; l?: 1 | 2 | 3 | 4 }> }) {
  return (
    <div className="rd rd--strip" role="img" aria-label={lines.map((l) => l.t).join(". ")}>
      <div className="rd__screen" aria-hidden="true">
        {lines.map((l, i) => (
          <div key={i} className={`rd__line l${l.l ?? 4}`}>
            {l.t}
          </div>
        ))}
      </div>
    </div>
  );
}
