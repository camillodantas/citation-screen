/**
 * Citation Screen as an OpenUI component library — the shared spec.
 *
 * This module is deliberately renderer-free (no JSX, no hooks) and imports
 * from @openuidev/lang-core — the framework-agnostic package meant for
 * servers — so the exact
 * same library object can be used in three places:
 *   1. the browser, where src/components/citation-screen-openui.tsx injects
 *      the real React renderers with `library.extend({ components: { override } })`;
 *   2. the server route /api/openui-prompt, which serves the generated
 *      system prompt a model would need to emit this UI;
 *   3. scripts/verify-openui.mjs, which parses generated programs with the
 *      official parser and fails on any error.
 *
 * The library decomposes the result screen into child components composed
 * by named statements (root first, so streaming renders progressively):
 *
 *   root = CitationScreen(header, [cat1, cat2], [blocker1], [fix1], "...", "...")
 *   header = ScoreHeader("example.com", 62, @GradeOf(62), "real", "...",
 *                        @OpenUrl("https://example.com/"),
 *                        @ReAudit("https://example.com/"),
 *                        @ToAssistant("Explain the blockers for example.com"))
 *   cat1 = CategoryCard("Indexability", 55, @GradeOf(55))
 *   blocker1 = BlockerItem("noindex", "...", "fail", "...", "...", true)
 *   fix1 = FixPlanItem(1, "noindex", "...", "...", 5, 1)
 *
 * @GradeOf is a library function (defineFunction), @ReAudit is a custom
 * library action (defineAction); @OpenUrl / @ToAssistant are OpenUI's
 * built-in action steps. Grades are computed inside the program by
 * @GradeOf, never passed in as literals.
 */
import {
  action,
  buildMessage,
  createLibrary,
  createParser,
  defineAction,
  defineComponent,
  defineFunction,
  generateSystemPrompt,
  parseMessage,
} from "@openuidev/lang-core";
import { z } from "zod/v4";
import { gradeOf, type Result } from "./citation";

/** @GradeOf(score) — letter grade, computed in the program. Single source
 * of truth is gradeOf() in citation.ts, shared with the audit itself. */
export const GradeOf = defineFunction({
  name: "GradeOf",
  description:
    "Letter grade A-F for a 0-100 readiness score (>=90 A, >=80 B, >=70 C, >=55 D, >=40 E, else F). Use it instead of writing a grade literal.",
  params: z.object({
    score: z.number().describe("Readiness score 0-100"),
  }),
  returns: z.string(),
  fn: ({ score }) => gradeOf(score),
});

/** @ReAudit(url) — custom action step. Delivered to the Renderer's
 * onAction as { type: "ReAudit", params: { url } }; the host page re-runs
 * the real server-side audit for that URL. */
export const ReAudit = defineAction({
  name: "ReAudit",
  description:
    "Re-run the Citation Screen audit for a URL. The host app performs a fresh server-side fetch; no model is involved.",
  params: z.object({
    url: z.string().describe("Absolute http(s) URL to audit again"),
  }),
});

export const scoreHeaderProps = z.object({
  host: z.string().describe("Audited hostname"),
  score: z.number().describe("Readiness score 0-100"),
  grade: z.string().describe("Letter grade — pass @GradeOf(score)"),
  source: z
    .enum(["real", "simulated"])
    .describe("real = fetched server-side; simulated = labelled fallback"),
  sourceNote: z.string().describe("Provenance line shown above the score"),
  openAction: action()
    .optional()
    .describe('Button action, e.g. @OpenUrl("https://example.com/")'),
  reauditAction: action()
    .optional()
    .describe('Button action, e.g. @ReAudit("https://example.com/")'),
  askAction: action()
    .optional()
    .describe('Button action, e.g. @ToAssistant("Explain the blockers")'),
});

export const categoryCardProps = z.object({
  name: z.string().describe("Category name, e.g. Indexability"),
  score: z.number().describe("Category score 0-100"),
  grade: z.string().describe("Letter grade — pass @GradeOf(score)"),
});

export const blockerItemProps = z.object({
  id: z.string().describe("Stable check id, e.g. noindex"),
  title: z.string().describe("Check title"),
  status: z.enum(["pass", "warn", "fail"]),
  detail: z.string().describe("Measured evidence for this check"),
  fix: z.string().describe("How to fix it"),
  defaultOpen: z.boolean().describe("Start expanded (first failing blocker)"),
});

export const fixPlanItemProps = z.object({
  rank: z.number().describe("1-based rank by impact per unit of effort"),
  checkId: z.string().describe("Id of the check this fix belongs to"),
  title: z.string().describe("Check title"),
  fix: z.string().describe("How to fix it"),
  impact: z.number().describe("Impact 1-5"),
  effort: z.number().describe("Effort 1-5"),
});

/** Placeholder renderer for the shared spec. The browser replaces every
 * component with its real React renderer via library.extend() — see
 * src/components/citation-screen-openui.tsx. Schemas, descriptions,
 * functions and actions (everything a model or the parser sees) are
 * identical either way, which scripts/verify-openui.mjs asserts. */
const specOnly = () => null;

export const ScoreHeaderSpec = defineComponent({
  name: "ScoreHeader",
  description:
    "Provenance banner, readiness score and grade for one audited page, with Open / Re-audit / Ask action buttons.",
  props: scoreHeaderProps,
  component: specOnly,
});

export const CategoryCardSpec = defineComponent({
  name: "CategoryCard",
  description: "One per-category score card with grade badge and bar.",
  props: categoryCardProps,
  component: specOnly,
});

export const BlockerItemSpec = defineComponent({
  name: "BlockerItem",
  description:
    "One tappable blocker check: status pill, expandable measured evidence and fix, and an add-to-plan toggle.",
  props: blockerItemProps,
  component: specOnly,
});

export const FixPlanItemSpec = defineComponent({
  name: "FixPlanItem",
  description:
    "One ranked fix-plan row with impact/effort dots; shows a Planned badge when the matching blocker is ticked.",
  props: fixPlanItemProps,
  component: specOnly,
});

export const citationScreenProps = z.object({
  header: ScoreHeaderSpec.ref,
  categories: z.array(CategoryCardSpec.ref),
  blockers: z.array(BlockerItemSpec.ref),
  fixPlan: z.array(FixPlanItemSpec.ref),
  blockersNote: z.string().describe("Intro line for the blockers section"),
  fixPlanNote: z.string().describe("Intro line for the fix-plan section"),
});

export const CitationScreenSpec = defineComponent({
  name: "CitationScreen",
  description:
    "AI-crawler readiness screen for one audited page. Compose it from named child statements: header, category cards, blockers, fix plan. Technical readiness only — never promise a citation in any AI engine.",
  props: citationScreenProps,
  component: specOnly,
});

// Renderer type is `unknown` here: the spec is framework-agnostic and the
// browser injects React renderers via extend() (see the component file).
export const citationBaseLibrary = createLibrary<unknown, typeof ReAudit>({
  components: [
    CitationScreenSpec,
    ScoreHeaderSpec,
    CategoryCardSpec,
    BlockerItemSpec,
    FixPlanItemSpec,
  ],
  root: "CitationScreen",
  functions: [GradeOf],
  actions: [ReAudit],
  componentGroups: [
    {
      name: "Citation Screen",
      components: [
        "CitationScreen",
        "ScoreHeader",
        "CategoryCard",
        "BlockerItem",
        "FixPlanItem",
      ],
      notes: [
        "Define root first referencing named child statements (header, cat1…, blocker1…, fix1…) so the screen renders progressively while streaming.",
        "Grades are always @GradeOf(score), never literals.",
        "This screen measures technical readiness of one page. It never measures or promises a citation in any AI engine.",
      ],
    },
  ],
});

/** Serialize a JS value as an OpenUI Lang literal (JSON-escaped strings —
 * the syntax the official parser accepts). */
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

export type CitationScreenData = {
  host: string;
  url: string;
  score: number;
  source: "real" | "simulated";
  sourceNote: string;
  blockersNote: string;
  fixPlanNote: string;
  categories: { name: string; score: number }[];
  blockers: {
    id: string;
    title: string;
    status: "pass" | "warn" | "fail";
    detail: string;
    fix: string;
    defaultOpen: boolean;
  }[];
  fixPlan: {
    rank: number;
    checkId: string;
    title: string;
    fix: string;
    impact: number;
    effort: number;
  }[];
};

/** Flatten an audit Result into the data the screen (OpenUI or the direct
 * React fallback) renders. Fix plan keeps the impact/effort ordering. */
export function resultToScreenData(result: Result): CitationScreenData {
  const blockers = result.checks.filter((c) => c.blocker);
  const firstFailId = blockers.find((c) => c.status === "fail")?.id;
  const fixPlan = result.checks
    .filter((c) => c.status !== "pass")
    .slice()
    .sort(
      (a, b) =>
        b.impact / b.effort - a.impact / a.effort || b.impact - a.impact,
    );
  return {
    host: result.host,
    url: result.finalUrl ?? result.url,
    score: result.score,
    source: result.source,
    sourceNote:
      result.source === "real"
        ? `fetched ${result.finalUrl ?? result.url} server-side (HTTP ${result.httpStatus ?? "?"})${result.fetchedAt ? ` at ${result.fetchedAt}` : ""}. Checks below are parsed from that response, robots.txt and llms.txt.`
        : `the real fetch failed${result.fallbackReason ? ` (${result.fallbackReason})` : ""}, so these checks are simulated from the URL only and labelled as such.`,
    blockersNote:
      result.source === "real"
        ? "Measured from the fetched page, its headers and robots.txt. Tap a blocker for the evidence and the fix; tick it when it is in your plan."
        : "Simulated demo checks (the real fetch failed). Tap a blocker for what it means and how to fix it.",
    fixPlanNote: "Ordered by impact per unit of effort, highest first.",
    categories: result.categories.map((c) => ({ name: c.name, score: c.score })),
    blockers: blockers.map((c) => ({
      id: c.id,
      title: c.title,
      status: c.status,
      detail: c.detail,
      fix: c.fix,
      defaultOpen: c.id === firstFailId,
    })),
    fixPlan: fixPlan.map((c, i) => ({
      rank: i + 1,
      checkId: c.id,
      title: c.title,
      fix: c.fix,
      impact: c.impact,
      effort: c.effort,
    })),
  };
}

/** Build the OpenUI Lang program for a result: root first (referencing
 * named child statements) so a streaming Renderer paints the header, then
 * category cards, blockers and the fix plan as statements arrive. */
export function resultToOpenUIProgram(result: Result): string {
  const d = resultToScreenData(result);
  const catRefs = d.categories.map((_, i) => `cat${i + 1}`);
  const blockerRefs = d.blockers.map((_, i) => `blocker${i + 1}`);
  const fixRefs = d.fixPlan.map((_, i) => `fix${i + 1}`);
  const lines = [
    `root = CitationScreen(header, [${catRefs.join(", ")}], [${blockerRefs.join(", ")}], [${fixRefs.join(", ")}], ${lit(d.blockersNote)}, ${lit(d.fixPlanNote)})`,
    `header = ScoreHeader(${lit(d.host)}, ${d.score}, @GradeOf(${d.score}), ${lit(d.source)}, ${lit(d.sourceNote)}, @OpenUrl(${lit(d.url)}), @ReAudit(${lit(d.url)}), @ToAssistant(${lit(`Explain the blockers for ${d.host} and what to fix first. Do not promise any AI citation.`)}))`,
    ...d.categories.map(
      (c, i) => `cat${i + 1} = CategoryCard(${lit(c.name)}, ${c.score}, @GradeOf(${c.score}))`,
    ),
    ...d.blockers.map(
      (b, i) =>
        `blocker${i + 1} = BlockerItem(${lit(b.id)}, ${lit(b.title)}, ${lit(b.status)}, ${lit(b.detail)}, ${lit(b.fix)}, ${lit(b.defaultOpen)})`,
    ),
    ...d.fixPlan.map(
      (f, i) =>
        `fix${i + 1} = FixPlanItem(${f.rank}, ${lit(f.checkId)}, ${lit(f.title)}, ${lit(f.fix)}, ${f.impact}, ${f.effort})`,
    ),
  ];
  return lines.join("\n");
}

/** Parse a program against the library with the official parser. */
export function validateProgram(program: string) {
  const parser = createParser(
    citationBaseLibrary.toJSONSchema(),
    citationBaseLibrary.root,
  );
  const parsed = parser.parse(program);
  return {
    ok: parsed.root !== null && parsed.meta.errors.length === 0,
    root: parsed.root?.typeName ?? null,
    statementCount: parsed.meta.statementCount,
    errors: parsed.meta.errors.map((e) => ({
      code: e.code,
      component: e.component,
      message: e.message,
    })),
    unresolved: parsed.meta.unresolved,
    orphaned: parsed.meta.orphaned,
  };
}

const PROMPT_PREAMBLE =
  "You emit Citation Screen interfaces in OpenUI Lang: the technical-readiness screen for one audited web page (score, category cards, blockers, fix plan). Only use check data you were given — never invent measurements, and never promise a citation or ranking in any AI engine.";

/** The prompt a model needs to emit this UI, generated from the library
 * itself (library.prompt). Includes a real example program. */
export function citationPrompt(exampleProgram: string): string {
  return citationBaseLibrary.prompt({
    preamble: PROMPT_PREAMBLE,
    examples: [exampleProgram],
  });
}

/** The same spec rendered as a full system prompt via
 * generateSystemPrompt({ library: library.toSpec() }). */
export function citationSystemPrompt(exampleProgram: string): string {
  return generateSystemPrompt({
    library: citationBaseLibrary.toSpec(),
    promptOptions: { preamble: PROMPT_PREAMBLE, examples: [exampleProgram] },
  });
}

/** Wrap a result program as a storable OpenUI message (buildMessage):
 * program as content, audit provenance as JSON context. parseMessage
 * reads it back; the content re-parses against the library. */
export function buildCitationMessage(result: Result): string {
  return buildMessage({
    content: resultToOpenUIProgram(result),
    context: {
      app: "citation-screen",
      host: result.host,
      url: result.finalUrl ?? result.url,
      score: result.score,
      grade: result.grade,
      source: result.source,
      fetchedAt: result.fetchedAt ?? null,
    },
    attributes: { app: "citation-screen", version: "1" },
    end: true,
  });
}

export function parseCitationMessage(raw: string) {
  const parsed = parseMessage(raw);
  return { ...parsed, validation: validateProgram(parsed.content) };
}
