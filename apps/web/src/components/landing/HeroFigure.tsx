"use client";

import { fmtAgo, humanize, num, str } from "@/lib/format";
import { buildTrace } from "./frames";
import { useLanding } from "./LandingLive";

/**
 * The hero object: the desk's latest decision, traced. Five stations on one spine (read, score,
 * propose, check, anchor), each with the value the agent produced and where it came from, ending in
 * the verdict that was written to Hedera. A signal runs down the spine on a loop; a new decision
 * replays the whole trace.
 */
export function HeroFigure() {
  const { status, real, live, now, net, error } = useLanding();
  const t = buildTrace(status, real);
  const q = status?.latestDecision?.quote;
  const tox = num(q?.toxicityScore);
  const mid = num(status?.snapshot?.saucerSwapPrice);
  const hashscan = str(status?.hashscanBase);
  const topicUrl = t.topic && hashscan ? `${hashscan.replace(/\/$/, "")}/topic/${t.topic}` : null;

  return (
    <figure className="hero__fig" aria-labelledby="trace-cap">
      <div className="plate trace" key={t.proof || "sample"}>
        <p className="plate__bar">
          <span>
            <b>Desk trace</b>
            <i>·</i>No. {t.no}
          </span>
          <span className={t.live ? "trace__when is-live" : "trace__when"}>{t.live ? `${net.label} · ${t.when ?? "n/a"}` : "Sample values"}</span>
        </p>

        <ol className="trace__steps">
          {t.steps.map((s, i) => (
            <li key={s.id} className="trace__step" style={{ ["--i" as string]: i }}>
              <span className="trace__node" aria-hidden="true" />
              <span className="trace__n">{s.n}</span>
              <span className="trace__body">
                <span className="trace__label">{s.label}</span>
                <span className="trace__note">{s.note}</span>
              </span>
              <span className={`trace__value${s.hit ? " is-hit" : ""}`}>
                {s.value}
                {s.id === "score" && t.tox !== null ? (
                  <span className="trace__meter" aria-hidden="true">
                    <span style={{ width: `${Math.max(2, Math.min(100, t.tox))}%` }} />
                  </span>
                ) : null}
                {s.id === "check" ? (
                  <span className="trace__checks" aria-hidden="true">
                    {t.checks.map((c, k) => (
                      <span key={c.short} style={{ ["--k" as string]: k }} className={c.passed === false ? "is-no" : c.passed === null ? "is-na" : ""} title={c.short} />
                    ))}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>

        <div className={`trace__verdict${t.vetoed ? " is-veto" : ""}`}>
          <span className="trace__verdict-k">Verdict</span>
          <span className="trace__verdict-v">
            <em>{humanize(t.verdict)}.</em>
          </span>
          <span className={`trace__edge${t.edgeHit ? " is-hit" : ""}`}>{t.edge}</span>
        </div>
      </div>

      <figcaption className="hero__cap" id="trace-cap">
        {topicUrl ? (
          <>
            <a href={topicUrl} target="_blank" rel="noreferrer noopener">
              Open the topic on HashScan
            </a>{" "}
            and find this hash: the verdict was written there before anything executed.
          </>
        ) : (
          <>One decision, start to finish: the model proposes, the risk kernel decides, and the hash goes to Hedera before anything executes.</>
        )}
        {t.live ? null : <span className="hero__cap-note"> Sample values until the agent reports.</span>}
      </figcaption>

      <p className="live" data-state={live}>
        <span className="live__dot" aria-hidden="true" />
        {real ? (
          <>
            <span className="live__val">HBAR ${mid === null ? "n/a" : mid.toFixed(5)}</span>
            <span className="live__val">
              TOX {tox === null ? "n/a" : Math.round(tox)} {str(q?.regime) ? humanize(q?.regime).toUpperCase() : ""}
            </span>
            <span className="live__src">
              {live === "live" ? "Live" : "Agent offline, last report"} · {net.label} · updated {fmtAgo(status?.agentHeartbeatMs, now)}
            </span>
          </>
        ) : (
          <span className="live__src">
            {live === "unreachable"
              ? `Gateway not reachable${error ? ` (${error})` : ""}. Values shown are samples.`
              : live === "placeholder"
                ? "Gateway up, waiting for the agent's first cycle. Values shown are samples."
                : "Connecting to the gateway…"}
          </span>
        )}
      </p>
    </figure>
  );
}
