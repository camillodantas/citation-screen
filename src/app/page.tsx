"use client";

/**
 * Citation Screen — Burn The Chat / OpenUI Buildathon.
 *
 * Real audit first: Analyze POSTs to /api/audit, which fetches the page
 * server-side (SSRF-guarded) plus /robots.txt and /llms.txt, parses the
 * actual HTML/headers, and returns checks in the shared Result shape
 * (src/lib/citation.ts) with source:"real".
 *
 * Only if that fetch fails does the labelled simulated fallback below run
 * (deterministic hash of the URL, every check marked "Simulated demo
 * check", banner says so). It measures technical readiness of one page —
 * never a real AI citation.
 *
 * OpenUI renders the result: checks become an OpenUI Lang program
 * (root = CitationScreen(header, [cat1, …], [blocker1, …], [fix1, …]))
 * streamed statement by statement into the official Renderer through a
 * defineComponent library — see src/lib/citation-openui-library.ts (spec)
 * and src/components/citation-screen-openui.tsx (renderers + actions).
 * The @ReAudit action button re-runs run() below; @OpenUrl opens the
 * audited page; @ToAssistant is recorded visibly (chat backend disabled,
 * no Gateway key). ThemeProvider below is just the Intelligent UI theme
 * shell around it.
 */

import { useRef, useState } from "react";
import { ThemeProvider } from "@openuidev/intelligent-ui-library";
import { buildResult, type Check, type Result, type Status } from "@/lib/citation";
import { OpenUICitationScreen } from "@/components/citation-screen-openui";

/** Stable string hash (FNV-1a) so a URL always yields the same fallback screen. */
function hash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function rand(seed: number, salt: string): number {
  return (hash(`${seed}:${salt}`) % 10000) / 10000;
}

function pick(r: number, failBelow: number, warnBelow: number): Status {
  if (r < failBelow) return "fail";
  if (r < warnBelow) return "warn";
  return "pass";
}

function normalize(raw: string): { withProtocol: string; u: URL } {
  const trimmed = raw.trim();
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const u = new URL(withProtocol);
  if (!u.hostname.includes(".") && u.hostname !== "localhost") {
    throw new Error("That does not look like a public URL. Try something like example.com/guide.");
  }
  return { withProtocol, u };
}

/** Simulated fallback — ONLY when the real server-side fetch fails. */
function analyzeSimulated(raw: string, fallbackReason: string): Result {
  const { withProtocol, u } = normalize(raw);
  const seed = hash(u.hostname + u.pathname);
  const isHttps = u.protocol === "https:";
  const pathParts = u.pathname.split("/").filter(Boolean);
  const hasQuery = u.search.length > 0;
  const slug = pathParts[pathParts.length - 1] ?? "";
  const slugWords = slug.split("-").filter(Boolean).length;
  const longUrl = withProtocol.length > 90;

  const checks: Check[] = [
    {
      id: "noindex", category: "Indexability", title: "No noindex directive",
      status: pick(rand(seed, "noindex"), 0.18, 0.38),
      detail: "Simulated demo check: a noindex meta tag or X-Robots-Tag header tells search and AI crawlers to drop this page entirely.",
      fix: "Remove noindex from the page template and response headers, then request re-indexing.",
      impact: 5, effort: 1, blocker: true,
    },
    {
      id: "robots", category: "Crawler access", title: "robots.txt allows AI/search bots",
      status: pick(rand(seed, "robots"), 0.22, 0.48),
      detail: "Simulated demo check: robots.txt rules for GPTBot, ClaudeBot, PerplexityBot and Googlebot decide whether crawlers may read this path at all.",
      fix: "Allow the AI/search user-agents on this path in robots.txt; keep private areas blocked explicitly.",
      impact: 5, effort: 2, blocker: true,
    },
    {
      id: "canonical", category: "Canonical & URL", title: "Canonical points to this URL",
      status: hasQuery ? "warn" : pick(rand(seed, "canonical"), 0.15, 0.42),
      detail: hasQuery
        ? "This URL carries query parameters, so the canonical tag must name the clean version or signals split across duplicates."
        : "Simulated demo check: a missing or cross-domain canonical can hand this page's signals to another URL.",
      fix: "Emit a self-referencing canonical on the clean URL and strip tracking parameters from internal links.",
      impact: 4, effort: 2, blocker: true,
    },
    {
      id: "schema", category: "Structured data", title: "Schema.org markup present",
      status: pick(rand(seed, "schema"), 0.3, 0.58),
      detail: "Simulated demo check: Article/FAQ/Product JSON-LD gives AI systems a machine-readable summary of what this page is.",
      fix: "Add JSON-LD that matches the visible content (type, headline, author, dates) and validate it.",
      impact: 4, effort: 3, blocker: true,
    },
    {
      id: "https", category: "Canonical & URL", title: "Served over HTTPS",
      status: isHttps ? "pass" : "fail",
      detail: isHttps
        ? "Parsed from the URL: protocol is https, the baseline crawlers expect."
        : "Parsed from the URL: plain http. Crawlers and browsers treat this as untrusted.",
      fix: "Force HTTPS with a valid certificate and redirect every http variant once.",
      impact: 4, effort: 2,
    },
    {
      id: "slug", category: "Answer readiness", title: "Readable, descriptive URL slug",
      status: pathParts.length === 0 ? "warn" : slugWords >= 2 && !longUrl ? "pass" : "warn",
      detail: pathParts.length === 0
        ? "Parsed from the URL: this is the homepage path, so the slug carries no topic signal."
        : `Parsed from the URL: final slug “${slug || "—"}” (${slugWords} word${slugWords === 1 ? "" : "s"}). Descriptive slugs help systems classify the page.`,
      fix: "Keep slugs short, lowercase and keyword-descriptive; redirect old variants in one hop.",
      impact: 2, effort: 3,
    },
    {
      id: "headings", category: "Answer readiness", title: "One clear H1 + question-shaped H2s",
      status: pick(rand(seed, "headings"), 0.25, 0.55),
      detail: "Simulated demo check: a single H1 and H2s phrased as the questions people ask make passages easy to lift into an answer.",
      fix: "One H1 naming the topic; H2s as real questions, each answered in the first two lines below it.",
      impact: 4, effort: 3,
    },
    {
      id: "metadata", category: "Metadata", title: "Title + meta description fit",
      status: pick(rand(seed, "metadata"), 0.2, 0.5),
      detail: "Simulated demo check: title and description are often the exact text an AI answer quotes or paraphrases.",
      fix: "Title under ~60 chars with the entity first; description that answers, not teases, in ~155 chars.",
      impact: 3, effort: 1,
    },
    {
      id: "freshness", category: "Metadata", title: "Visible author + updated date",
      status: pick(rand(seed, "freshness"), 0.28, 0.6),
      detail: "Simulated demo check: named author and a real updated date are trust signals answer engines weigh.",
      fix: "Show author name/role and last-updated date on the page and in JSON-LD; update both together.",
      impact: 3, effort: 2,
    },
    {
      id: "render", category: "Crawler access", title: "Content in initial HTML (no JS wall)",
      status: pick(rand(seed, "render"), 0.24, 0.52),
      detail: "Simulated demo check: many AI crawlers do not execute JavaScript. Content that only appears after JS is invisible to them.",
      fix: "Server-render the main content and headings; treat client JS as enhancement, not the source.",
      impact: 5, effort: 4,
    },
  ];

  return buildResult(withProtocol, u.hostname, checks, {
    source: "simulated",
    fallbackReason,
  });
}

const EXAMPLES = [
  "https://example.com/",
  "https://en.wikipedia.org/wiki/Search_engine_optimization",
  "https://www.openui.com/",
];

export default function Page() {
  const [input, setInput] = useState(EXAMPLES[0]);
  const [state, setState] = useState<"empty" | "loading" | "error" | "success">("empty");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const runId = useRef(0);

  async function run(value: string) {
    const id = ++runId.current;
    if (!value.trim()) {
      setState("error");
      setError("Paste a URL first — or tap one of the examples below.");
      setResult(null);
      return;
    }
    try {
      normalize(value);
    } catch (e) {
      setResult(null);
      setState("error");
      setError(e instanceof Error ? e.message : "That URL could not be parsed. Check it and try again.");
      return;
    }
    setState("loading");
    setError("");
    let failure = "";
    try {
      const res = await fetch("/api/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: value.trim() }),
      });
      const data = (await res.json().catch(() => null)) as
        | Result
        | { error?: string }
        | null;
      if (id !== runId.current) return;
      if (res.ok && data && "checks" in data) {
        setResult(data);
        setState("success");
        return;
      }
      failure =
        data && "error" in data && data.error
          ? data.error
          : `audit API returned HTTP ${res.status}`;
    } catch {
      if (id !== runId.current) return;
      failure = "audit API unreachable";
    }
    // Real fetch failed → labelled simulated fallback, never silent.
    try {
      setResult(analyzeSimulated(value, failure));
      setState("success");
    } catch (e) {
      setResult(null);
      setState("error");
      setError(e instanceof Error ? e.message : "That URL could not be parsed. Check it and try again.");
    }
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
            Real audit: the server fetches your page, robots.txt and llms.txt
            and parses what actually comes back — no AI model is called, and
            no citation is measured or promised. If the fetch fails, a
            clearly labelled simulated fallback is shown instead.
          </p>
        </header>

        <form
          className="cs-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(input);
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
              {state === "loading" ? "Auditing…" : "Analyze"}
            </button>
          </div>
          <p id="cs-hint" className="cs-hint">
            Try an example (fetched live):
          </p>
          <div className="cs-chips">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                className="cs-chip"
                onClick={() => {
                  setInput(ex);
                  void run(ex);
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
              One tap on <strong>Analyze</strong> fetches the page server-side
              and renders — through OpenUI Lang — the readiness score, the
              blockers that can keep a page out of AI answers, and the fix
              plan ordered by impact per unit of effort.
            </p>
          </section>
        )}

        {state === "loading" && (
          <section className="cs-empty" aria-live="polite" aria-busy="true">
            <h2>Fetching the page like a crawler…</h2>
            <p>Reading the HTML, headers, robots.txt and llms.txt server-side.</p>
          </section>
        )}

        {state === "error" && (
          <section className="cs-error" role="alert">
            <h2>Could not analyze that</h2>
            <p>{error}</p>
          </section>
        )}

        {state === "success" && result && (
          <OpenUICitationScreen
            key={result.url + (result.fetchedAt ?? "")}
            result={result}
            onReAudit={(url) => {
              setInput(url);
              void run(url);
            }}
          />
        )}
      </main>
    </ThemeProvider>
  );
}
