"use client";

/**
 * OpenUI is the renderer of the result screen — not a wrapper.
 *
 * `CitationScreen` is a real OpenUI component: defined with
 * `defineComponent` + a Zod props schema from @openuidev/react-lang,
 * registered in a `createLibrary` library whose root is CitationScreen.
 * For every audit (real or simulated fallback) the page generates an
 * OpenUI Lang program from the checks —
 *   root = CitationScreen("example.com", 62, "D", "real", [...], [...])
 * — validates it with the official parser (createParser), and renders it
 * through the official <Renderer>. If parsing ever fails, the same view
 * renders directly as React so the user never sees a blank screen.
 */
import { useMemo, useState } from "react";
import {
  createLibrary,
  createParser,
  defineComponent,
  Renderer,
} from "@openuidev/react-lang";
import { z } from "zod/v4";
import type { Result, Status } from "@/lib/citation";

const checkSchema = z.object({
  id: z.string(),
  category: z.string(),
  title: z.string(),
  status: z.enum(["pass", "warn", "fail"]),
  detail: z.string(),
  fix: z.string(),
  impact: z.number(),
  effort: z.number(),
  blocker: z.boolean(),
});

const citationScreenProps = z.object({
  host: z.string().describe("Audited hostname"),
  score: z.number().describe("Readiness score 0-100"),
  grade: z.string().describe("Letter grade A-F"),
  source: z
    .enum(["real", "simulated"])
    .describe("real = fetched server-side; simulated = labelled fallback"),
  sourceNote: z.string().describe("Provenance line shown above the score"),
  categories: z.array(
    z.object({ name: z.string(), score: z.number(), grade: z.string() }),
  ),
  checks: z.array(checkSchema),
});

type CitationScreenProps = z.infer<typeof citationScreenProps>;

const STATUS_LABEL: Record<Status, string> = {
  pass: "Pass",
  warn: "Warning",
  fail: "Blocker",
};

/** The actual screen. Rendered by OpenUI Lang via the component below,
 * and directly as the fallback if the program ever fails to parse. */
export function CitationScreenView(props: CitationScreenProps) {
  const { host, score, grade, source, sourceNote, categories, checks } = props;
  const blockers = checks.filter((c) => c.blocker);
  const fixPlan = checks
    .filter((c) => c.status !== "pass")
    .slice()
    .sort((a, b) => b.impact / b.effort - a.impact / a.effort || b.impact - a.impact);
  const [openId, setOpenId] = useState<string | null>(
    () => blockers.find((c) => c.status === "fail")?.id ?? null,
  );
  const [planned, setPlanned] = useState<Set<string>>(new Set());

  function togglePlanned(id: string) {
    setPlanned((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="cs-results">
      <section aria-labelledby="cs-score-h">
        <p className="cs-honest" role="note">
          {source === "real" ? "Real audit — " : "Simulated fallback — "}
          {sourceNote}
        </p>
        <div className="cs-score-head">
          <div>
            <h2 id="cs-score-h">Readiness score</h2>
            <p className="cs-host">{host}</p>
          </div>
          <div
            className={`cs-grade cs-grade-${grade}`}
            aria-label={`Grade ${grade}, score ${score} of 100`}
          >
            <span className="cs-grade-letter">{grade}</span>
            <span className="cs-grade-num">{score}/100</span>
          </div>
        </div>
        <div className="cs-cards">
          {categories.map((cat) => (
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
          {source === "real"
            ? "Measured from the fetched page, its headers and robots.txt. Tap a blocker for the evidence and the fix; tick it when it is in your plan."
            : "Simulated demo checks (the real fetch failed). Tap a blocker for what it means and how to fix it."}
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
                  <span className={`cs-pill cs-pill-${c.status}`}>
                    {STATUS_LABEL[c.status]}
                  </span>
                  <span className="cs-chevron" aria-hidden="true">
                    {open ? "▾" : "▸"}
                  </span>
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
          {planned.size > 0 &&
            ` ${planned.size} item${planned.size === 1 ? "" : "s"} in your plan.`}
        </p>
        {fixPlan.length === 0 ? (
          <p className="cs-allpass">
            Every check passes. Keep it that way on the next publish.
          </p>
        ) : (
          <ol className="cs-plan">
            {fixPlan.map((c, i) => (
              <li key={c.id} className="cs-plan-item">
                <span className="cs-plan-rank">{i + 1}</span>
                <div className="cs-plan-main">
                  <p className="cs-plan-title">
                    {c.title}
                    {planned.has(c.id) && (
                      <span className="cs-pill cs-pill-planned">Planned</span>
                    )}
                  </p>
                  <p className="cs-plan-fix">{c.fix}</p>
                </div>
                <div
                  className="cs-plan-meta"
                  aria-label={`Impact ${c.impact} of 5, effort ${c.effort} of 5`}
                >
                  <span>
                    Impact {"●".repeat(c.impact)}
                    {"○".repeat(5 - c.impact)}
                  </span>
                  <span>
                    Effort {"●".repeat(c.effort)}
                    {"○".repeat(5 - c.effort)}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <footer className="cs-foot">
        <p>
          Rendered by OpenUI Lang (defineComponent + Renderer). Technical
          readiness of one page — measured, not promised. No citation in any
          AI engine is measured or guaranteed.
        </p>
      </footer>
    </div>
  );
}

const CitationScreen = defineComponent({
  name: "CitationScreen",
  description:
    "AI-crawler readiness screen for one audited page: score cards, tappable blockers with evidence and fixes, and an impact/effort fix plan.",
  props: citationScreenProps,
  component: ({ props }) => <CitationScreenView {...props} />,
});

export const citationLibrary = createLibrary({
  components: [CitationScreen],
  root: "CitationScreen",
});

/** Serialize a JS value as an OpenUI Lang literal (bare object keys,
 * JSON-escaped strings — the syntax the official parser accepts). */
function lit(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (Array.isArray(value)) return `[${value.map(lit).join(", ")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .map(([k, v]) => `${k}: ${lit(v)}`)
      .join(", ")}}`;
  return "null";
}

export function resultToProps(result: Result): CitationScreenProps {
  const sourceNote =
    result.source === "real"
      ? `fetched ${result.finalUrl ?? result.url} server-side (HTTP ${result.httpStatus ?? "?"})${result.fetchedAt ? ` at ${result.fetchedAt}` : ""}. Checks below are parsed from that response, robots.txt and llms.txt.`
      : `the real fetch failed${result.fallbackReason ? ` (${result.fallbackReason})` : ""}, so these checks are simulated from the URL only and labelled as such.`;
  return {
    host: result.host,
    score: result.score,
    grade: result.grade,
    source: result.source,
    sourceNote,
    categories: result.categories,
    checks: result.checks.map((c) => ({ ...c, blocker: c.blocker ?? false })),
  };
}

/** Build the OpenUI Lang program for a result. Positional args follow the
 * Zod schema order: host, score, grade, source, sourceNote, categories, checks. */
export function resultToOpenUIProgram(result: Result): string {
  const p = resultToProps(result);
  return `root = CitationScreen(${[
    p.host,
    p.score,
    p.grade,
    p.source,
    p.sourceNote,
    p.categories,
    p.checks,
  ]
    .map(lit)
    .join(", ")})`;
}

/** Render a result through OpenUI Lang; direct React fallback on parse error. */
export function OpenUICitationScreen({ result }: { result: Result }) {
  const program = useMemo(() => resultToOpenUIProgram(result), [result]);
  const parseOk = useMemo(() => {
    try {
      const parser = createParser(
        citationLibrary.toJSONSchema(),
        citationLibrary.root,
      );
      const parsed = parser.parse(program);
      return parsed.root !== null && parsed.meta.errors.length === 0;
    } catch {
      return false;
    }
  }, [program]);
  const [renderFailed, setRenderFailed] = useState(false);

  if (!parseOk || renderFailed) {
    return <CitationScreenView {...resultToProps(result)} />;
  }
  return (
    <Renderer
      response={program}
      library={citationLibrary}
      onError={(errors) => {
        if (errors.some((e) => e.severity !== "warning")) setRenderFailed(true);
      }}
    />
  );
}
