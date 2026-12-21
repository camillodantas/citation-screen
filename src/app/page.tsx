"use client";

/**
 * Citation Screen — minimum viable build for Burn The Chat / OpenUI Buildathon.
 *
 * Honest scope: this is a LOCAL DEMO. It never fetches the pasted page and
 * never calls an AI model or any network service. The checks below are
 * deterministic simulations derived only from parsing the URL string
 * (protocol, host, path, query) plus a stable hash of it, so the same URL
 * always produces the same screen. It measures *technical readiness of one
 * page* as a demo — it is NOT a real AI-citation measurement.
 *
 * OpenUI reuse without a key: the screen is wrapped in the OpenUI
 * Intelligent UI library's ThemeProvider (@openuidev/intelligent-ui-library),
 * the same component library the scaffold's chat answers render with
 * (src/lib/library.ts). No THESYS_API_KEY, no cloud call, no network.
 */

import { useMemo, useRef, useState } from "react";
import { ThemeProvider } from "@openuidev/intelligent-ui-library";

type Status = "pass" | "warn" | "fail";

type Check = {
  id: string;
  category: string;
  title: string;
  status: Status;
  detail: string;
  fix: string;
  impact: 1 | 2 | 3 | 4 | 5;
  effort: 1 | 2 | 3 | 4 | 5;
  blocker?: boolean;
};

type Result = {
  url: string;
  host: string;
  score: number;
  grade: string;
  checks: Check[];
  categories: { name: string; score: number; grade: string }[];
};

/** Stable string hash (FNV-1a) so a URL always yields the same demo screen. */
function hash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic pseudo-random in [0,1) from a seed + salt. */
function rand(seed: number, salt: string): number {
  return (hash(`${seed}:${salt}`) % 10000) / 10000;
}

function gradeOf(score: number): string {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 55) return "D";
  if (score >= 40) return "E";
  return "F";
}

function statusScore(s: Status): number {
  return s === "pass" ? 100 : s === "warn" ? 55 : 10;
}

function pick(r: number, failBelow: number, warnBelow: number): Status {
  if (r < failBelow) return "fail";
  if (r < warnBelow) return "warn";
  return "pass";
}

function analyze(raw: string): Result {
  const trimmed = raw.trim();
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const u = new URL(withProtocol);
  if (!u.hostname.includes(".") && u.hostname !== "localhost") {
    throw new Error("That does not look like a public URL. Try something like example.com/guide.");
  }
  const seed = hash(u.hostname + u.pathname);
  const isHttps = u.protocol === "https:";
  const pathParts = u.pathname.split("/").filter(Boolean);
  const hasQuery = u.search.length > 0;
  const slug = pathParts[pathParts.length - 1] ?? "";
  const slugWords = slug.split("-").filter(Boolean).length;
  const longUrl = withProtocol.length > 90;

  const checks: Check[] = [
    {
      id: "noindex",
      category: "Indexability",
      title: "No noindex directive",
      status: pick(rand(seed, "noindex"), 0.18, 0.38),
      detail:
        "Simulated demo check: a noindex meta tag or X-Robots-Tag header tells search and AI crawlers to drop this page entirely.",
      fix: "Remove noindex from the page template and response headers, then request re-indexing.",
      impact: 5,
      effort: 1,
      blocker: true,
    },
    {
      id: "robots",
      category: "Crawler access",
      title: "robots.txt allows AI/search bots",
      status: pick(rand(seed, "robots"), 0.22, 0.48),
      detail:
        "Simulated demo check: robots.txt rules for GPTBot, ClaudeBot, PerplexityBot and Googlebot decide whether crawlers may read this path at all.",
      fix: "Allow the AI/search user-agents on this path in robots.txt; keep private areas blocked explicitly.",
      impact: 5,
      effort: 2,
      blocker: true,
    },
    {
      id: "canonical",
      category: "Canonical & URL",
      title: "Canonical points to this URL",
      status: hasQuery ? "warn" : pick(rand(seed, "canonical"), 0.15, 0.42),
      detail: hasQuery
        ? "This URL carries query parameters, so the canonical tag must name the clean version or signals split across duplicates."
        : "Simulated demo check: a missing or cross-domain canonical can hand this page's signals to another URL.",
      fix: "Emit a self-referencing canonical on the clean URL and strip tracking parameters from internal links.",
      impact: 4,
      effort: 2,
      blocker: true,
    },
    {
      id: "schema",
      category: "Structured data",
      title: "Schema.org markup present",
      status: pick(rand(seed, "schema"), 0.3, 0.58),
      detail:
        "Simulated demo check: Article/FAQ/Product JSON-LD gives AI systems a machine-readable summary of what this page is.",
      fix: "Add JSON-LD that matches the visible content (type, headline, author, dates) and validate it.",
      impact: 4,
      effort: 3,
      blocker: true,
    },
    {
      id: "https",
      category: "Canonical & URL",
      title: "Served over HTTPS",
      status: isHttps ? "pass" : "fail",
      detail: isHttps
        ? "Parsed from the URL: protocol is https, the baseline crawlers expect."
        : "Parsed from the URL: plain http. Crawlers and browsers treat this as untrusted.",
      fix: "Force HTTPS with a valid certificate and redirect every http variant once.",
      impact: 4,
      effort: 2,
    },
    {
      id: "slug",
      category: "Answer readiness",
      title: "Readable, descriptive URL slug",
      status: pathParts.length === 0 ? "warn" : slugWords >= 2 && !longUrl ? "pass" : "warn",
      detail:
        pathParts.length === 0
          ? "Parsed from the URL: this is the homepage path, so the slug carries no topic signal."
          : `Parsed from the URL: final slug “${slug || "—"}” (${slugWords} word${slugWords === 1 ? "" : "s"}). Descriptive slugs help systems classify the page.`,
      fix: "Keep slugs short, lowercase and keyword-descriptive; redirect old variants in one hop.",
      impact: 2,
      effort: 3,
    },
    {
      id: "headings",
      category: "Answer readiness",
      title: "One clear H1 + question-shaped H2s",
      status: pick(rand(seed, "headings"), 0.25, 0.55),
      detail:
        "Simulated demo check: a single H1 and H2s phrased as the questions people ask make passages easy to lift into an answer.",
      fix: "One H1 naming the topic; H2s as real questions, each answered in the first two lines below it.",
      impact: 4,
      effort: 3,
    },
    {
      id: "metadata",
      category: "Metadata",
      title: "Title + meta description fit",
      status: pick(rand(seed, "metadata"), 0.2, 0.5),
      detail:
        "Simulated demo check: title and description are often the exact text an AI answer quotes or paraphrases.",
      fix: "Title under ~60 chars with the entity first; description that answers, not teases, in ~155 chars.",
      impact: 3,
      effort: 1,
    },
    {
      id: "freshness",
      category: "Metadata",
      title: "Visible author + updated date",
      status: pick(rand(seed, "freshness"), 0.28, 0.6),
      detail:
        "Simulated demo check: named author and a real updated date are trust signals answer engines weigh.",
      fix: "Show author name/role and last-updated date on the page and in JSON-LD; update both together.",
      impact: 3,
      effort: 2,
    },
    {
      id: "render",
      category: "Crawler access",
      title: "Content in initial HTML (no JS wall)",
      status: pick(rand(seed, "render"), 0.24, 0.52),
      detail:
        "Simulated demo check: many AI crawlers do not execute JavaScript. Content that only appears after JS is invisible to them.",
      fix: "Server-render the main content and headings; treat client JS as enhancement, not the source.",
      impact: 5,
      effort: 4,
    },
  ];

  const score = Math.round(
    checks.reduce((sum, c) => sum + statusScore(c.status) * c.impact, 0) /
      checks.reduce((sum, c) => sum + c.impact, 0),
  );

  const catNames = [...new Set(checks.map((c) => c.category))];
  const categories = catNames.map((name) => {
    const inCat = checks.filter((c) => c.category === name);
    const s = Math.round(
      inCat.reduce((sum, c) => sum + statusScore(c.status), 0) / inCat.length,
    );
    return { name, score: s, grade: gradeOf(s) };
  });

  return { url: withProtocol, host: u.hostname, score, grade: gradeOf(score), checks, categories };
}

const EXAMPLES = [
  "https://example.com/guides/ai-citation-readiness",
  "https://example.com/",
  "http://shop.example.com/product?id=42&utm_source=test",
];

const STATUS_LABEL: Record<Status, string> = {
  pass: "Pass",
  warn: "Warning",
  fail: "Blocker",
};

export default function Page() {
  const [input, setInput] = useState(EXAMPLES[0]);
  const [state, setState] = useState<"empty" | "loading" | "error" | "success">("empty");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [planned, setPlanned] = useState<Set<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const blockers = useMemo(
    () => (result ? result.checks.filter((c) => c.blocker) : []),
    [result],
  );
  const fixPlan = useMemo(
    () =>
      result
        ? result.checks
            .filter((c) => c.status !== "pass")
            .slice()
            .sort((a, b) => b.impact / b.effort - a.impact / a.effort || b.impact - a.impact)
        : [],
    [result],
  );

  function run(value: string) {
    if (timer.current) clearTimeout(timer.current);
    if (!value.trim()) {
      setState("error");
      setError("Paste a URL first — or tap one of the examples below.");
      setResult(null);
      return;
    }
    setState("loading");
    setError("");
    timer.current = setTimeout(() => {
      try {
        const r = analyze(value);
        setResult(r);
        setPlanned(new Set());
        setOpenId(r.checks.find((c) => c.blocker && c.status === "fail")?.id ?? null);
        setState("success");
      } catch (e) {
        setResult(null);
        setState("error");
        setError(e instanceof Error ? e.message : "That URL could not be parsed. Check it and try again.");
      }
    }, 650);
  }

  function togglePlanned(id: string) {
    setPlanned((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <ThemeProvider mode="light">
      <main className="cs-shell">
        <header className="cs-hero">
          <p className="cs-eyebrow">Citation Screen · OpenUI Buildathon</p>
          <h1>Paste a URL. Get the screen an AI crawler sees.</h1>
          <p className="cs-sub">
            Score cards, blockers and a tap-through fix plan — no wall of text.
          </p>
          <p className="cs-honest" role="note">
            Local demo: checks are simulated deterministically from the URL only.
            No page is fetched and no AI model is called. This is technical
            readiness of one page — measured, not promised. Not a real citation.
          </p>
        </header>

        <form
          className="cs-form"
          onSubmit={(e) => {
            e.preventDefault();
            run(input);
          }}
        >
          <label className="cs-label" htmlFor="cs-url">
            Page URL
          </label>
          <div className="cs-row">
            <input
              id="cs-url"
              className="cs-input"
              type="text"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="https://example.com/guide"
              aria-describedby="cs-hint"
            />
            <button className="cs-cta" type="submit" disabled={state === "loading"}>
              {state === "loading" ? "Analyzing…" : "Analyze"}
            </button>
          </div>
          <p id="cs-hint" className="cs-hint">
            Try an example:
          </p>
          <div className="cs-chips">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                className="cs-chip"
                onClick={() => {
                  setInput(ex);
                  run(ex);
                }}
              >
                {ex.replace("https://", "").replace("http://", "")}
              </button>
            ))}
          </div>
        </form>

        {state === "empty" && (
          <section className="cs-empty" aria-live="polite">
            <h2>Your screen will appear here</h2>
            <p>
              One tap on <strong>Analyze</strong> renders the readiness score,
              the blockers that can keep a page out of AI answers, and the fix
              plan ordered by impact per unit of effort.
            </p>
          </section>
        )}

        {state === "loading" && (
          <section className="cs-empty" aria-live="polite" aria-busy="true">
            <h2>Rendering the crawler screen…</h2>
            <p>Parsing the URL and running the local demo checks.</p>
          </section>
        )}

        {state === "error" && (
          <section className="cs-error" role="alert">
            <h2>Could not analyze that</h2>
            <p>{error}</p>
          </section>
        )}

        {state === "success" && result && (
          <div className="cs-results">
            <section aria-labelledby="cs-score-h">
              <div className="cs-score-head">
                <div>
                  <h2 id="cs-score-h">Readiness score</h2>
                  <p className="cs-host">{result.host}</p>
                </div>
                <div className={`cs-grade cs-grade-${result.grade}`} aria-label={`Grade ${result.grade}, score ${result.score} of 100`}>
                  <span className="cs-grade-letter">{result.grade}</span>
                  <span className="cs-grade-num">{result.score}/100</span>
                </div>
              </div>
              <div className="cs-cards">
                {result.categories.map((cat) => (
                  <article key={cat.name} className="cs-card">
                    <p className="cs-card-name">{cat.name}</p>
                    <p className="cs-card-score">
                      {cat.score}
                      <span className={`cs-badge cs-badge-${cat.grade}`}>{cat.grade}</span>
                    </p>
                    <div
                      className="cs-bar"
                      role="img"
                      aria-label={`${cat.name}: ${cat.score} of 100, grade ${cat.grade}`}
                    >
                      <span style={{ width: `${cat.score}%` }} />
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <section aria-labelledby="cs-blockers-h">
              <h2 id="cs-blockers-h">Blockers — tap to inspect</h2>
              <p className="cs-section-sub">
                Simulated demo checks. Tap a blocker for what it means and how
                to fix it; tick it when it is in your plan.
              </p>
              <ul className="cs-blockers">
                {blockers.map((c) => {
                  const open = openId === c.id;
                  return (
                    <li key={c.id} className={`cs-blocker cs-status-${c.status}`}>
                      <button
                        type="button"
                        className="cs-blocker-btn"
                        aria-expanded={open}
                        onClick={() => setOpenId(open ? null : c.id)}
                      >
                        <span className={`cs-dot cs-dot-${c.status}`} aria-hidden="true" />
                        <span className="cs-blocker-title">{c.title}</span>
                        <span className={`cs-pill cs-pill-${c.status}`}>{STATUS_LABEL[c.status]}</span>
                        <span className="cs-chevron" aria-hidden="true">{open ? "▾" : "▸"}</span>
                      </button>
                      {open && (
                        <div className="cs-blocker-body">
                          <p>{c.detail}</p>
                          <p>
                            <strong>Fix:</strong> {c.fix}
                          </p>
                          <label className="cs-plan-toggle">
                            <input
                              type="checkbox"
                              checked={planned.has(c.id)}
                              onChange={() => togglePlanned(c.id)}
                            />
                            Add to my fix plan
                          </label>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>

            <section aria-labelledby="cs-plan-h">
              <h2 id="cs-plan-h">Fix plan — impact × effort</h2>
              <p className="cs-section-sub">
                Ordered by impact per unit of effort, highest first.
                {planned.size > 0 && ` ${planned.size} item${planned.size === 1 ? "" : "s"} in your plan.`}
              </p>
              {fixPlan.length === 0 ? (
                <p className="cs-allpass">Every demo check passes. Keep it that way on the next publish.</p>
              ) : (
                <ol className="cs-plan">
                  {fixPlan.map((c, i) => (
                    <li key={c.id} className="cs-plan-item">
                      <span className="cs-plan-rank">{i + 1}</span>
                      <div className="cs-plan-main">
                        <p className="cs-plan-title">
                          {c.title}
                          {planned.has(c.id) && <span className="cs-pill cs-pill-planned">Planned</span>}
                        </p>
                        <p className="cs-plan-fix">{c.fix}</p>
                      </div>
                      <div className="cs-plan-meta" aria-label={`Impact ${c.impact} of 5, effort ${c.effort} of 5`}>
                        <span>Impact {"●".repeat(c.impact)}{"○".repeat(5 - c.impact)}</span>
                        <span>Effort {"●".repeat(c.effort)}{"○".repeat(5 - c.effort)}</span>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <footer className="cs-foot">
              <p>
                Built with OpenUI. Technical readiness of one page, from a local
                deterministic demo — no page fetched, no citation measured.
              </p>
            </footer>
          </div>
        )}
      </main>
    </ThemeProvider>
  );
}
