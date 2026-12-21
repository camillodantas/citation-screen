"use client";

/**
 * OpenUI is the renderer of the result screen — not a wrapper.
 *
 * The library spec (schemas, @GradeOf function, @ReAudit custom action,
 * program builder, prompt/message helpers) lives in
 * src/lib/citation-openui-library.ts so the server route and the verify
 * script share it. Here the real React renderers are injected into that
 * spec with `library.extend({ components: { override } })`:
 *
 *   CitationScreen (root) ── ScoreHeader   (@OpenUrl / @ReAudit / @ToAssistant)
 *                         ├─ CategoryCard  × n   (grade via @GradeOf)
 *                         ├─ BlockerItem   × n   (tap to inspect, plan toggle)
 *                         └─ FixPlanItem   × n   (impact × effort ranking)
 *
 * For every audit the page generates an OpenUI Lang program (root first,
 * named child statements), validates it with the official parser, then
 * streams it into the official <Renderer> statement by statement
 * (isStreaming) so the header paints first. Buttons fire OpenUI actions
 * through useTriggerAction; the Renderer's onAction hands them to the host
 * page (open the audited URL, re-run the audit, or record an assistant
 * message — the chat backend is disabled in this build, and the UI says
 * so). If parsing/rendering ever fails, the same views render directly as
 * React so the user never sees a blank screen.
 */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  defineComponent,
  Renderer,
  useIsStreaming,
  useTriggerAction,
  type ActionPlan,
  type Library,
} from "@openuidev/react-lang";
import { z } from "zod/v4";
import type { Result, Status } from "@/lib/citation";
import {
  ReAudit,
  blockerItemProps,
  buildCitationMessage,
  categoryCardProps,
  citationBaseLibrary,
  citationPrompt,
  citationScreenProps,
  fixPlanItemProps,
  parseCitationMessage,
  resultToOpenUIProgram,
  resultToScreenData,
  scoreHeaderProps,
  validateProgram,
  type CitationScreenData,
} from "@/lib/citation-openui-library";
import { gradeOf } from "@/lib/citation";

const STATUS_LABEL: Record<Status, string> = {
  pass: "Pass",
  warn: "Warning",
  fail: "Blocker",
};

/** "Add to my fix plan" state, shared between BlockerItem (the toggle)
 * and FixPlanItem (the Planned badge) across the Renderer tree. */
const PlannedContext = createContext<{
  planned: Set<string>;
  toggle: (id: string) => void;
}>({ planned: new Set(), toggle: () => {} });

function PlannedProvider({ children }: { children: ReactNode }) {
  const [planned, setPlanned] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setPlanned((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <PlannedContext.Provider value={{ planned, toggle }}>
      {children}
    </PlannedContext.Provider>
  );
}

type HeaderCallbacks = {
  onOpen?: () => void;
  onReAudit?: () => void;
  onAsk?: () => void;
};

export function ScoreHeaderView(
  props: {
    host: string;
    score: number;
    grade: string;
    source: "real" | "simulated";
    sourceNote: string;
  } & HeaderCallbacks,
) {
  const { host, score, grade, source, sourceNote, onOpen, onReAudit, onAsk } =
    props;
  return (
    <>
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
      {(onOpen || onReAudit || onAsk) && (
        <div className="cs-actions">
          {onOpen && (
            <button type="button" className="cs-chip" onClick={onOpen}>
              Open audited page
            </button>
          )}
          {onReAudit && (
            <button type="button" className="cs-chip" onClick={onReAudit}>
              Re-audit
            </button>
          )}
          {onAsk && (
            <button type="button" className="cs-chip" onClick={onAsk}>
              Ask about blockers
            </button>
          )}
        </div>
      )}
    </>
  );
}

export function CategoryCardView(props: {
  name: string;
  score: number;
  grade: string;
}) {
  const { name, score, grade } = props;
  return (
    <article className="cs-card">
      <p className="cs-card-name">{name}</p>
      <p className="cs-card-score">
        {score}
        <span className={`cs-badge cs-badge-${grade}`}>{grade}</span>
      </p>
      <div
        className="cs-bar"
        role="img"
        aria-label={`${name}: ${score} of 100, grade ${grade}`}
      >
        <span style={{ width: `${score}%` }} />
      </div>
    </article>
  );
}

export function BlockerItemView(props: {
  id: string;
  title: string;
  status: Status;
  detail: string;
  fix: string;
  defaultOpen: boolean;
}) {
  const { id, title, status, detail, fix, defaultOpen } = props;
  const [open, setOpen] = useState(defaultOpen);
  const { planned, toggle } = useContext(PlannedContext);
  return (
    <li className={`cs-blocker cs-status-${status}`}>
      <button
        type="button"
        className="cs-blocker-btn"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className={`cs-dot cs-dot-${status}`} aria-hidden="true" />
        <span className="cs-blocker-title">{title}</span>
        <span className={`cs-pill cs-pill-${status}`}>
          {STATUS_LABEL[status]}
        </span>
        <span className="cs-chevron" aria-hidden="true">
          {open ? "▾" : "▸"}
        </span>
      </button>
      {open && (
        <div className="cs-blocker-body">
          <p>{detail}</p>
          <p>
            <strong>Fix:</strong> {fix}
          </p>
          <label className="cs-plan-toggle">
            <input
              type="checkbox"
              checked={planned.has(id)}
              onChange={() => toggle(id)}
            />
            Add to my fix plan
          </label>
        </div>
      )}
    </li>
  );
}

export function FixPlanItemView(props: {
  rank: number;
  checkId: string;
  title: string;
  fix: string;
  impact: number;
  effort: number;
}) {
  const { rank, checkId, title, fix, impact, effort } = props;
  const { planned } = useContext(PlannedContext);
  return (
    <li className="cs-plan-item">
      <span className="cs-plan-rank">{rank}</span>
      <div className="cs-plan-main">
        <p className="cs-plan-title">
          {title}
          {planned.has(checkId) && (
            <span className="cs-pill cs-pill-planned">Planned</span>
          )}
        </p>
        <p className="cs-plan-fix">{fix}</p>
      </div>
      <div
        className="cs-plan-meta"
        aria-label={`Impact ${impact} of 5, effort ${effort} of 5`}
      >
        <span>
          Impact {"●".repeat(impact)}
          {"○".repeat(5 - impact)}
        </span>
        <span>
          Effort {"●".repeat(effort)}
          {"○".repeat(5 - effort)}
        </span>
      </div>
    </li>
  );
}

/** Section shell shared by the OpenUI root component and the fallback. */
function ScreenShell({
  header,
  categories,
  blockers,
  fixPlan,
  blockersNote,
  fixPlanNote,
  hasFixes,
  streaming = false,
}: {
  header: ReactNode;
  categories: ReactNode;
  blockers: ReactNode;
  fixPlan: ReactNode;
  blockersNote: string;
  fixPlanNote: string;
  hasFixes: boolean;
  streaming?: boolean;
}) {
  const { planned } = useContext(PlannedContext);
  return (
    <div className="cs-results" aria-busy={streaming || undefined}>
      <section aria-labelledby="cs-score-h">
        {header}
        <div className="cs-cards">{categories}</div>
      </section>

      <section aria-labelledby="cs-blockers-h">
        <h2 id="cs-blockers-h">Blockers — tap to inspect</h2>
        <p className="cs-section-sub">{blockersNote}</p>
        <ul className="cs-blockers">{blockers}</ul>
      </section>

      <section aria-labelledby="cs-plan-h">
        <h2 id="cs-plan-h">Fix plan — impact × effort</h2>
        <p className="cs-section-sub">
          {fixPlanNote}
          {planned.size > 0 &&
            ` ${planned.size} item${planned.size === 1 ? "" : "s"} in your plan.`}
        </p>
        {!hasFixes ? (
          <p className="cs-allpass">
            Every check passes. Keep it that way on the next publish.
          </p>
        ) : (
          <ol className="cs-plan">{fixPlan}</ol>
        )}
      </section>

      <footer className="cs-foot">
        <p>
          Rendered by OpenUI Lang (defineComponent library + Renderer).
          Technical readiness of one page — measured, not promised. No
          citation in any AI engine is measured or guaranteed.
        </p>
      </footer>
    </div>
  );
}

/** Direct React fallback: same views, no OpenUI program. */
export function CitationScreenView({
  data,
  callbacks,
}: {
  data: CitationScreenData;
  callbacks?: HeaderCallbacks;
}) {
  return (
    <PlannedProvider>
      <ScreenShell
        header={
          <ScoreHeaderView
            host={data.host}
            score={data.score}
            grade={gradeOf(data.score)}
            source={data.source}
            sourceNote={data.sourceNote}
            {...callbacks}
          />
        }
        categories={data.categories.map((c) => (
          <CategoryCardView
            key={c.name}
            name={c.name}
            score={c.score}
            grade={gradeOf(c.score)}
          />
        ))}
        blockers={data.blockers.map((b) => (
          <BlockerItemView key={b.id} {...b} />
        ))}
        fixPlan={data.fixPlan.map((f) => (
          <FixPlanItemView key={f.checkId} {...f} />
        ))}
        blockersNote={data.blockersNote}
        fixPlanNote={data.fixPlanNote}
        hasFixes={data.fixPlan.length > 0}
      />
    </PlannedProvider>
  );
}

/* ------------------------------------------------------------------ */
/* Real OpenUI components: same schemas as the spec, real renderers.   */
/* ------------------------------------------------------------------ */

const ScoreHeader = defineComponent({
  name: "ScoreHeader",
  description:
    "Provenance banner, readiness score and grade for one audited page, with Open / Re-audit / Ask action buttons.",
  props: scoreHeaderProps,
  component: ScoreHeaderComponent,
});

function ScoreHeaderComponent({
  props,
}: {
  props: z.infer<typeof scoreHeaderProps>;
}) {
  const triggerAction = useTriggerAction();
    // Action props arrive evaluated as ActionPlans ({ steps: [...] }).
    const fire = (label: string, plan: unknown) => () => {
      if (plan) void triggerAction(label, undefined, plan as ActionPlan);
    };
    return (
      <ScoreHeaderView
        host={props.host}
        score={props.score}
        grade={props.grade}
        source={props.source}
        sourceNote={props.sourceNote}
        onOpen={
          props.openAction
            ? fire("Open audited page", props.openAction)
            : undefined
        }
        onReAudit={
          props.reauditAction
            ? fire("Re-audit", props.reauditAction)
            : undefined
        }
        onAsk={
          props.askAction
            ? fire("Ask about blockers", props.askAction)
            : undefined
        }
      />
    );
}

const CategoryCard = defineComponent({
  name: "CategoryCard",
  description: "One per-category score card with grade badge and bar.",
  props: categoryCardProps,
  component: ({ props }) => <CategoryCardView {...props} />,
});

const BlockerItem = defineComponent({
  name: "BlockerItem",
  description:
    "One tappable blocker check: status pill, expandable measured evidence and fix, and an add-to-plan toggle.",
  props: blockerItemProps,
  component: ({ props }) => <BlockerItemView {...props} />,
});

const FixPlanItem = defineComponent({
  name: "FixPlanItem",
  description:
    "One ranked fix-plan row with impact/effort dots; shows a Planned badge when the matching blocker is ticked.",
  props: fixPlanItemProps,
  component: ({ props }) => <FixPlanItemView {...props} />,
});

const CitationScreen = defineComponent({
  name: "CitationScreen",
  description:
    "AI-crawler readiness screen for one audited page. Compose it from named child statements: header, category cards, blockers, fix plan. Technical readiness only — never promise a citation in any AI engine.",
  props: citationScreenProps,
  component: CitationScreenComponent,
});

function CitationScreenComponent({
  props,
  renderNode,
}: {
  props: z.infer<typeof citationScreenProps>;
  renderNode: (value: unknown) => ReactNode;
}) {
  const streaming = useIsStreaming();
  return (
    <ScreenShell
      streaming={streaming}
      header={renderNode(props.header)}
      categories={renderNode(props.categories)}
      blockers={renderNode(props.blockers)}
      fixPlan={renderNode(props.fixPlan)}
      blockersNote={props.blockersNote}
      fixPlanNote={props.fixPlanNote}
      hasFixes={
        Array.isArray(props.fixPlan) && props.fixPlan.length > 0
      }
    />
  );
}

/** The library the Renderer uses: shared spec + real renderers. The cast
 * bridges the framework-agnostic spec (renderer type unknown, built with
 * lang-core so the server can import it) to react-lang's Library type. */
export const citationLibrary = citationBaseLibrary.extend({
  components: {
    override: [CitationScreen, ScoreHeader, CategoryCard, BlockerItem, FixPlanItem],
  },
}) as unknown as Library<typeof ReAudit>;

/* ------------------------------------------------------------------ */
/* Host: streaming reveal, onAction, copy-as-message, developers box.  */
/* ------------------------------------------------------------------ */

export type CitationActionHandlers = {
  /** @ReAudit(url) — re-run the real audit. */
  onReAudit?: (url: string) => void;
};

export function OpenUICitationScreen({
  result,
  onReAudit,
}: {
  result: Result;
  onReAudit?: (url: string) => void;
}) {
  const program = useMemo(() => resultToOpenUIProgram(result), [result]);
  const data = useMemo(() => resultToScreenData(result), [result]);
  const validation = useMemo(() => validateProgram(program), [program]);
  const statements = useMemo(() => program.split("\n"), [program]);
  const [renderFailed, setRenderFailed] = useState(false);
  const [actionNote, setActionNote] = useState<string | null>(null);
  const [copyNote, setCopyNote] = useState<string | null>(null);
  // Progressive reveal: root + header first (root alone has no header yet),
  // then one statement at a time. Instant under prefers-reduced-motion.
  // The page keys this component by result, so each audit mounts fresh.
  const [revealed, setRevealed] = useState(() =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? statements.length
      : Math.min(2, statements.length),
  );
  const streaming = revealed < statements.length;
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (statements.length <= 2) return;
    timer.current = setInterval(() => {
      setRevealed((n) => {
        if (n >= statements.length) {
          if (timer.current) clearInterval(timer.current);
          return n;
        }
        return n + 1;
      });
    }, 35);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [statements]);

  const fallbackCallbacks: HeaderCallbacks = {
    onOpen: () => openAuditedUrl(data.url),
    onReAudit: onReAudit ? () => onReAudit(data.url) : undefined,
    onAsk: () =>
      setActionNote(
        `Assistant message recorded: "Explain the blockers for ${data.host} and what to fix first." Chat is disabled in this build (no OpenUI Gateway key), so nothing was sent to a model.`,
      ),
  };

  async function copyAsMessage() {
    const message = buildCitationMessage(result);
    const back = parseCitationMessage(message);
    const proof = back.validation.ok
      ? `parseMessage read it back: ${back.validation.statementCount} statements, 0 parser errors.`
      : "Warning: the stored message did not re-parse cleanly.";
    try {
      await navigator.clipboard.writeText(message);
      setCopyNote(`Copied as a storable OpenUI message. ${proof}`);
    } catch {
      setCopyNote(
        `Clipboard unavailable in this browser — the message is in the developers box below. ${proof}`,
      );
    }
  }

  const prompt = useMemo(() => citationPrompt(program), [program]);

  return (
    <div>
      {!validation.ok || renderFailed ? (
        <CitationScreenView data={data} callbacks={fallbackCallbacks} />
      ) : (
        <PlannedProvider>
          <Renderer
            response={statements.slice(0, revealed).join("\n")}
            library={citationLibrary}
            isStreaming={streaming}
            onAction={(event) => {
              if (event.type === "open_url") {
                const url = String(event.params.url ?? "");
                if (!openAuditedUrl(url))
                  setActionNote(`Refused to open a non-http(s) URL: ${url}`);
              } else if (event.type === "ReAudit") {
                const url = String(event.params.url ?? data.url);
                setActionNote(`Re-auditing ${url} — fresh server-side fetch.`);
                onReAudit?.(url);
              } else if (event.type === "continue_conversation") {
                setActionNote(
                  `Assistant message recorded: "${event.humanFriendlyMessage}" Chat is disabled in this build (no OpenUI Gateway key), so nothing was sent to a model.`,
                );
              } else {
                setActionNote(`Action received: ${event.type}`);
              }
            }}
            onError={(errors) => {
              if (
                !streaming &&
                errors.some((e) => e.severity !== "warning")
              )
                setRenderFailed(true);
            }}
          />
        </PlannedProvider>
      )}

      {actionNote && (
        <p className="cs-action-note" role="status">
          {actionNote}
        </p>
      )}

      <div className="cs-actions cs-result-actions">
        <button type="button" className="cs-chip" onClick={copyAsMessage}>
          Copy result as OpenUI message
        </button>
      </div>
      {copyNote && (
        <p className="cs-action-note" role="status">
          {copyNote}
        </p>
      )}

      <details className="cs-dev">
        <summary>For developers — the OpenUI program &amp; library prompt</summary>
        <p>
          This screen is an OpenUI Lang program rendered by{" "}
          <code>@openuidev/react-lang</code>: a <code>defineComponent</code>{" "}
          library (CitationScreen composing ScoreHeader, CategoryCard,
          BlockerItem, FixPlanItem), a <code>@GradeOf</code> library
          function, a custom <code>@ReAudit</code> action plus built-in{" "}
          <code>@OpenUrl</code>/<code>@ToAssistant</code> steps, streamed
          statement by statement into the <code>Renderer</code>. Parser
          check on this program: {validation.statementCount} statements,{" "}
          {validation.errors.length} errors. The generated library prompt
          (also at <a href="/api/openui-prompt">/api/openui-prompt</a>) is
          what a model would need to emit this same UI.
        </p>
        <h3>Program for this result</h3>
        <pre>{program}</pre>
        <h3>Generated library prompt (library.prompt())</h3>
        <pre>{prompt}</pre>
      </details>
    </div>
  );
}

/** Open only http(s) URLs, in a new tab without opener access. */
function openAuditedUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  } catch {
    return false;
  }
  window.open(url, "_blank", "noopener,noreferrer");
  return true;
}
