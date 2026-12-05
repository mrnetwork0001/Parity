import Link from "next/link";
import "@/styles/landing.css";
import "@/styles/landing-motion.css";
import "@/styles/buy.css";
import { Mark } from "@/components/brand/Mark";
import { AgentSnippets } from "@/components/landing/AgentSnippets";
import { BuyQuote } from "@/components/landing/BuyQuote";
import { Economics } from "@/components/landing/Economics";
import { Features } from "@/components/landing/Features";
import { Guardrails } from "@/components/landing/Guardrails";
import { HeroFigure } from "@/components/landing/HeroFigure";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { LandingNav } from "@/components/landing/LandingNav";
import { LiveProvider } from "@/components/landing/LandingLive";
import { Motion } from "@/components/landing/Motion";
import { Strip } from "@/components/landing/Readout";
import { DOCS_URL, GATEWAY_URL, REPO_URL } from "@/lib/config";

const USES: Array<{ n: string; title: string; body: string; lines: Array<{ t: string; l?: 1 | 2 | 3 | 4 }> }> = [
  {
    n: "01",
    title: "Decide whether to be in the pool at all",
    body: "Liquidity only pays when fee yield beats what arbitrageurs take. The desk compares the two every cycle, picks the range with the best expected value, and stays out when none has one.",
    lines: [
      { t: "FEES 0.106%/day   LVR 0.123%/day", l: 4 },
      { t: "VERDICT  HOLD, stay out of the pool", l: 3 },
    ],
  },
  {
    n: "02",
    title: "Check a swap before you send it",
    body: "An agent about to swap HBAR asks for a clearance. It gets the safe slippage, how many clips to split into, and a guarantee: if the fill slips past it, the fee comes back in USDC.",
    lines: [
      { t: "SELL_HBAR 500    CLEARED", l: 4 },
      { t: "GUARANTEE 46 bp  SPLIT x2", l: 3 },
    ],
  },
  {
    n: "03",
    title: "Judge the seller before you pay",
    body: "Every forecast is on Hedera before its outcome exists, and every score after. A buyer can recompute the hit rate from the Mirror Node instead of trusting the desk's word.",
    lines: [
      { t: "SCORED 25   HITS 17   68.0%", l: 4 },
      { t: "TARGET 80%  CREDIBILITY 60/100", l: 3 },
    ],
  },
];

const STACK: Array<{ cat: string; tag?: string; name: string; href: string; role: string; id?: string; wide?: boolean }> = [
  {
    cat: "Audit",
    tag: "HCS",
    name: "Hedera Consensus Service",
    href: "https://hedera.com/service/consensus-service/",
    role: "Three topics: every decision proof, every forecast and its score, and every line of the profit and loss ledger, in order and timestamped.",
    id: "parity.decision.v1 · parity.track.v1 · parity.pnl.v1",
    wide: true,
  },
  {
    cat: "Venue",
    tag: "Mainnet",
    name: "SaucerSwap V2",
    href: "https://www.saucerswap.finance",
    role: "The HBAR/USDC pool the desk reads and trades: about $2.8M of liquidity at a 0.15% fee. Read from the REST API and the pool's own sqrt price.",
    id: "pool 0.0.3964804",
    wide: true,
  },
  { cat: "Verification", name: "Hedera Mirror Node", href: "https://docs.hedera.com/hedera/sdks-and-apis/rest-api", role: "Payments, swap fills, balances and topic messages, read back to check every claim.", id: "mainnet-public.mirrornode" },
  { cat: "Payments", tag: "x402", name: "Blocky402", href: "https://blocky402.com", role: "The x402 facilitator on Hedera: verifies and settles each USDC or HBAR payment, and pays the network fee.", id: "USDC 0.0.456858 · HBAR" },
  { cat: "Payments", tag: "Base", name: "PayAI", href: "https://facilitator.payai.network", role: "Settles USDC on Base for agents whose wallets live on EVM chains, at the same USD price.", id: "eip155:8453" },
  { cat: "Execution", name: "Hedera Agent Kit", href: "https://github.com/hashgraph/hedera-agent-kit", role: "Swaps through the SaucerSwap plugin, and the host for Parity's own plugin.", id: "@parity/hedera-agent-kit-plugin" },
  { cat: "Prices", name: "Kraken and CoinGecko", href: "https://www.kraken.com", role: "Independent reference prices. The desk uses their median, never the pool against itself.", id: "median(kraken, coingecko)" },
  { cat: "Identity", tag: "ENSv2", name: "ENS", href: "https://ens.domains", role: "The mandate, the kill switch, the agent profile and payment preferences, as text records.", id: "ENSIP-25 · 26 · 28 · 31" },
  { cat: "Registry", name: "ERC-8004", href: "https://eips.ethereum.org/EIPS/eip-8004", role: "The on-chain agent registration the ENS record points back to.", id: "0x8004A169…a432" },
  { cat: "Hook", tag: "Unichain", name: "Uniswap v4", href: "https://docs.uniswap.org/contracts/v4/overview", role: "A dynamic-fee hook that charges more when the desk scores the flow as toxic.", id: "ParityLvrShieldHook.sol" },
  { cat: "Reasoning", tag: "Pays per call", name: "Any OpenAI-compatible model", href: "/docs/risk-kernel", role: "Proposes actions when the treasury can afford it, and pays for each call itself, booked to the ledger. The quant engine takes over when it cannot.", id: "LLM_BASE_URL" },
];

export default function Home() {
  return (
    <div className="lp">
      <Motion />
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      {/* Shared drawing part: the arrowhead of the dimension lines. */}
      <svg className="sprite" aria-hidden="true" focusable="false">
        <defs>
          <marker id="dim" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M0 1.6 L10 5 L0 8.4 Z" className="dim-arw" />
          </marker>
        </defs>
      </svg>

      <LiveProvider>
        <LandingNav />

        <main id="main">
          {/* ============================================================ Hero */}
          <section className="hero" id="top" aria-labelledby="hero-title">
            <div className="page hero__grid">
              <div className="hero__text">
                <p className="eyebrow eyebrow--status">
                  <span className="eyebrow__dot" aria-hidden="true" />
                  Autonomous LP risk desk <i>·</i> <b>Hedera mainnet</b>
                </p>
                <h1 className="hero__title" id="hero-title">
                  The LP desk that pays its own <em>way.</em>
                </h1>
                <p className="hero__promise">It prices pool risk, vetoes bad trades and sells what it knows.</p>
                <p className="hero__lede">
                  A model proposes, eight deterministic checks decide, and every verdict lands on Hedera before anything executes.
                </p>
                <div className="cta-row">
                  <Link className="btn btn--primary" href="/app">
                    Launch app
                  </Link>
                  <a className="btn btn--ghost" href="#buy">
                    Buy a live quote
                  </a>
                  <Link className="btn btn--quiet" href={DOCS_URL}>
                    Docs
                  </Link>
                </div>
                <p className="hero__note">
                  <span className="tag tag--warn">Mainnet</span>
                  <span>Live on mainnet: trades are capped at $5 and by the mandate on desk.parity-vault.eth, which can pause the desk at any time. Not financial advice.</span>
                </p>
              </div>
              <HeroFigure />
            </div>
          </section>

          {/* ============================================================ 01 What it is for */}
          <section className="sec" id="uses" aria-labelledby="uses-title">
            <div className="page">
              <header className="sec__head sec__head--row">
                <p className="eyebrow">
                  <b>01</b> <i>·</i> What it is for
                </p>
                <h2 className="sec__title" id="uses-title">
                  Built for three <em>decisions.</em>
                </h2>
                <p className="sec__lede">Each one used to be a guess or a trust exercise. Parity turns it into a number with its working shown, on Hedera.</p>
              </header>
              <ol className="cells cells--3">
                {USES.map((u) => (
                  <li key={u.n} className="cell">
                    <p className="cell__n">{u.n}</p>
                    <h3 className="cell__title">{u.title}</h3>
                    <p>{u.body}</p>
                    <Strip lines={u.lines} />
                  </li>
                ))}
              </ol>
            </div>
          </section>

          {/* ============================================================ Stack */}
          <section className="sec" id="stack" aria-labelledby="stack-title">
            <div className="page">
              <header className="sec__head sec__head--row">
                <p className="eyebrow">
                  <b>Stack</b> <i>·</i> Built on
                </p>
                <h2 className="sec__title" id="stack-title">
                  Real rails, mainnet <em>first.</em>
                </h2>
                <p className="sec__lede">Every live value on this page comes from one of these. Testnet stays selectable for development; signals always come from the liquid mainnet pool.</p>
              </header>
              <ul className="int__grid">
                {STACK.map((s) => (
                  <li key={s.name} className={`int__cell ${s.wide ? "int__cell--wide" : ""}`}>
                    <p className="cell__n">
                      {s.cat}
                      {s.tag ? <span className="tag">{s.tag}</span> : null}
                    </p>
                    <h3 className="int__name">
                      <a href={s.href} rel="noopener noreferrer" target="_blank">
                        {s.name}
                      </a>
                    </h3>
                    <p className="int__role">{s.role}</p>
                    {s.id ? <p className="int__id">{s.id}</p> : null}
                  </li>
                ))}
              </ul>
              <div className="int__hosts">
                <div>
                  <p className="eyebrow">Tracks</p>
                  <p>Built for ETHGlobal Agentic Markets.</p>
                </div>
                <ul className="int__tracks">
                  <li className="int__track">
                    <b>Hedera</b>
                    <span>Most profitable agent · smartest DeFi agent</span>
                  </li>
                  <li className="int__track">
                    <b>Uniswap Foundation</b>
                    <span>v4 dynamic-fee hook</span>
                  </li>
                  <li className="int__track">
                    <b>ENS</b>
                    <span>Agent identity and mandate</span>
                  </li>
                </ul>
              </div>
              <p className="int__note">Parity uses these services&apos; public APIs. Not affiliated with or endorsed by any of them; names belong to their owners.</p>
            </div>
          </section>

          {/* ============================================================ 02 How it works */}
          <section className="sec" id="how" aria-labelledby="how-title">
            <div className="page">
              <header className="sec__head sec__head--row">
                <p className="eyebrow">
                  <b>02</b> <i>·</i> How it works
                </p>
                <h2 className="sec__title" id="how-title">
                  The model proposes. Code <em>decides.</em>
                </h2>
                <p className="sec__lede">One cycle, end to end. The model is the only step that is not deterministic, and it can only suggest. Nothing executes before the verdict is on Hedera.</p>
              </header>
              <HowItWorks />
            </div>
          </section>

          {/* ============================================================ 03 Features */}
          <section className="sec" id="features" aria-labelledby="features-title">
            <div className="page">
              <header className="sec__head sec__head--row">
                <p className="eyebrow">
                  <b>03</b> <i>·</i> Features
                </p>
                <h2 className="sec__title" id="features-title">
                  Built so you never have to <em>trust it.</em>
                </h2>
                <p className="sec__lede">
                  Each feature leaves something checkable behind: a topic message, a Mirror Node record, a text record or a contract. The readout shows sample values; the desk
                  shows the live ones.
                </p>
              </header>
              <Features />
            </div>
          </section>

          {/* ============================================================ 04 For agents */}
          <section className="sec" id="agents" aria-labelledby="agents-title">
            <div className="page split">
              <div>
                <header className="sec__head">
                  <p className="eyebrow">
                    <b>04</b> <i>·</i> For agents
                  </p>
                  <h2 className="sec__title" id="agents-title">
                    Call it in one <em>line.</em>
                  </h2>
                  <p className="sec__lede">Discovery is free. Signals are pay-per-call at one USD price: USDC or HBAR on Hedera, or USDC on Base. The answer tells your agent whether to trade, how much slippage is safe and how many clips to use.</p>
                </header>
                <ul className="endpoints">
                  <li>
                    <code>GET /ucp.json</code>
                    <span className="ep__what">Agent card: prices, topics, guarantee policy, track record</span>
                    <span className="ep__price tag">Free</span>
                  </li>
                  <li>
                    <code>GET /x402/toxicity-quote</code>
                    <span className="ep__what">Score, regime, safe slippage, split count</span>
                    <span className="ep__price tag tag--signal">x402</span>
                  </li>
                  <li>
                    <code>POST /x402/rebalance-plan</code>
                    <span className="ep__what">EV-optimal tick range and hedge</span>
                    <span className="ep__price tag tag--signal">x402</span>
                  </li>
                  <li>
                    <code>POST /x402/protected-execute</code>
                    <span className="ep__what">Pre-trade clearance with a slippage guarantee</span>
                    <span className="ep__price tag tag--signal">x402</span>
                  </li>
                  <li>
                    <code>POST /guarantee/claim</code>
                    <span className="ep__what">Refund if a cleared swap slipped too far</span>
                    <span className="ep__price tag">Free</span>
                  </li>
                </ul>
                <p className="sec__lede">Quote and plan take USDC or HBAR on Hedera, or USDC on Base. Protected-execute takes USDC on Hedera, because its refund is paid there. Safe to retry: send the same <code>Idempotency-Key</code> and you get the stored reply back, never a second charge.</p>
                <BuyQuote />
              </div>
              <AgentSnippets />
            </div>
          </section>

          {/* ============================================================ 05 Economics */}
          <section className="sec" id="economics" aria-labelledby="economics-title">
            <div className="page">
              <header className="sec__head sec__head--row">
                <p className="eyebrow">
                  <b>05</b> <i>·</i> Economics
                </p>
                <h2 className="sec__title" id="economics-title">
                  A business with public <em>books.</em>
                </h2>
                <p className="sec__lede">The desk earns per call and pays for every model call and every byte it writes to Hedera. Runway decides how it behaves, so it never needs a top-up to stay honest.</p>
              </header>
              <Economics />
            </div>
          </section>

          {/* ============================================================ 06 Guardrails */}
          <section className="sec" id="guardrails" aria-labelledby="guardrails-title">
            <div className="page split">
              <div>
                <header className="sec__head">
                  <p className="eyebrow">
                    <b>06</b> <i>·</i> Guardrails
                  </p>
                  <h2 className="sec__title" id="guardrails-title">
                    A model with money needs firm <em>limits.</em>
                  </h2>
                  <p className="sec__lede">The worst a bad proposal can do is be refused. Same inputs, same verdict, same SHA-256 hash, and anyone can replay it. The hash also covers the numbers a quote buyer acts on, so each paid quote can show they match what Hedera stamped.</p>
                </header>
                <ul className="facts">
                  <li>
                    <strong>Fail closed.</strong> If the ENS mandate cannot be read, or is revoked, the desk pauses. There is no default that trades.
                  </li>
                  <li>
                    <strong>Capped twice.</strong> The mandate caps each trade, and a hard per-trade cap in the agent applies on top of it.
                  </li>
                  <li>
                    <strong>Off by default.</strong> Live execution needs <code>LIVE_EXECUTION=true</code>. Until then the desk decides, proves and sells, but does not trade.
                  </li>
                  <li>
                    <strong>The model cannot override.</strong> An LLM proposal that the quant model does not also recommend becomes a hold.
                  </li>
                  <li>
                    <strong>Evidence, not advice.</strong> Parity scores risk with fixed rules and publishes how well it did. It is not financial advice.
                  </li>
                </ul>
              </div>
              <Guardrails />
            </div>
          </section>

          {/* ============================================================ 07 Get started */}
          <section className="sec close" id="start" aria-labelledby="start-title">
            <div className="page split">
              <div>
                <header className="sec__head">
                  <p className="eyebrow">
                    <b>07</b> <i>·</i> Get started
                  </p>
                  <h2 className="sec__title" id="start-title">
                    See every number for <em>yourself.</em>
                  </h2>
                  <p className="sec__lede">The desk shows the market, the verdicts, the books and the forecasts, each with a link to the chain.</p>
                </header>
                <div className="cta-row">
                  <Link className="btn btn--primary" href="/app">
                    Launch app
                  </Link>
                  <Link className="btn btn--ghost" href={DOCS_URL}>
                    Read the docs
                  </Link>
                </div>
              </div>
              <div>
                <ol className="start">
                  <li>
                    <span className="start__n">1</span>
                    <p>
                      <strong>Read-only, no keys.</strong> Start the gateway and the agent and the desk reads the mainnet pool and the reference prices, scores the flow and runs
                      the kernel. Nothing is signed.
                    </p>
                  </li>
                  <li>
                    <span className="start__n">2</span>
                    <p>
                      <strong>Add keys to make it a business.</strong> A funded Hedera account and three HCS topics for the proofs and the books, a Blocky402 key to settle
                      payments, and an ENS name for the mandate.
                    </p>
                  </li>
                  <li>
                    <span className="start__n">3</span>
                    <p>
                      <strong>Everything else is in the docs.</strong> Environment, endpoints, the kernel and the limits are in the <Link href={DOCS_URL}>documentation</Link>.
                    </p>
                  </li>
                </ol>
                <dl className="qa">
                  <div>
                    <dt>Is it real money?</dt>
                    <dd>Mainnet by default. Trading stays off until you turn it on, and the mandate caps it.</dd>
                  </div>
                  <div>
                    <dt>Do I need an account?</dt>
                    <dd>No. Agents pay per call with x402; reading the desk is free.</dd>
                  </div>
                  <div>
                    <dt>Can I check its record?</dt>
                    <dd>Yes. Forecasts and scores are HCS messages; the desk recomputes the hit rate from the Mirror Node.</dd>
                  </div>
                </dl>
              </div>
            </div>
          </section>
        </main>

        <footer className="footer">
          <div className="page">
            <div className="footer__grid">
              <div className="footer__brand">
                <span className="wordmark wordmark--footer">
                  <Mark className="wordmark__mark" size={52} />
                  <span className="wordmark__name">Parity</span>
                </span>
                <p className="footer__about">
                  Parity is an autonomous LP risk desk on Hedera. It scores the order flow in the SaucerSwap V2 HBAR/USDC pool, lets eight deterministic checks decide what
                  to do, writes every verdict to Hedera Consensus Service, and pays its own way by selling risk quotes and slippage-guaranteed clearances to other agents.
                </p>
              </div>
              <nav className="footer__col" aria-labelledby="footer-product">
                <h2 className="footer__h" id="footer-product">
                  Product
                </h2>
                <ul className="footer__links">
                  <li>
                    <Link href="/app">Launch app</Link>
                  </li>
                  <li>
                    <a href="#how">How it works</a>
                  </li>
                  <li>
                    <a href="#features">Features</a>
                  </li>
                  <li>
                    <a href="#economics">Economics</a>
                  </li>
                  <li>
                    <a href="#guardrails">Guardrails</a>
                  </li>
                </ul>
              </nav>
              <nav className="footer__col" aria-labelledby="footer-built">
                <h2 className="footer__h" id="footer-built">
                  Built on
                </h2>
                <ul className="footer__links">
                  <li>
                    <a href="https://hedera.com" rel="noopener noreferrer" target="_blank">
                      Hedera
                    </a>
                  </li>
                  <li>
                    <a href="https://www.saucerswap.finance" rel="noopener noreferrer" target="_blank">
                      SaucerSwap
                    </a>
                  </li>
                  <li>
                    <a href="https://ens.domains" rel="noopener noreferrer" target="_blank">
                      ENS
                    </a>
                  </li>
                  <li>
                    <a href="https://docs.uniswap.org/contracts/v4/overview" rel="noopener noreferrer" target="_blank">
                      Uniswap v4
                    </a>
                  </li>
                  <li>
                    <a href="https://www.x402.org" rel="noopener noreferrer" target="_blank">
                      x402
                    </a>
                  </li>
                </ul>
              </nav>
              <nav className="footer__col" aria-labelledby="footer-resources">
                <h2 className="footer__h" id="footer-resources">
                  Resources
                </h2>
                <ul className="footer__links">
                  <li>
                    <Link href={DOCS_URL}>Documentation</Link>
                  </li>
                  <li>
                    <a href={`${GATEWAY_URL}/ucp.json`} target="_blank" rel="noopener noreferrer">
                      Agent card
                    </a>
                  </li>
                  <li>
                    <a href={`${GATEWAY_URL}/track-record`} target="_blank" rel="noopener noreferrer">
                      Track record JSON
                    </a>
                  </li>
                  {REPO_URL ? (
                    <li>
                      <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                        Source on GitHub
                      </a>
                    </li>
                  ) : null}
                </ul>
              </nav>
            </div>
            <div className="footer__base">
              <p className="footer__made">Built for ETHGlobal Agentic Markets: Hedera, Uniswap Foundation and ENS tracks.</p>
              <p className="footer__fine">Experimental software on Hedera mainnet. Not financial advice. Not affiliated with Hedera, SaucerSwap, ENS, Uniswap, Blocky402 or PayAI.</p>
            </div>
          </div>
        </footer>
      </LiveProvider>
    </div>
  );
}
