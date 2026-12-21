/**
 * Verify the OpenUI maximization against the real library spec.
 *
 * Imports src/lib/citation-openui-library.ts directly (Node type
 * stripping + scripts/ts-hooks.mjs for extensionless imports) and checks:
 *   1. generated programs parse with the official parser, 0 errors
 *      (normal result, all-pass result with empty fix plan);
 *   2. root-first streaming: the header renders before later statements
 *      arrive, categories/blockers/fixes appear progressively;
 *   3. @GradeOf matches gradeOf() at every boundary;
 *   4. library.prompt() and generateSystemPrompt() teach every component,
 *      @GradeOf, @ReAudit, @OpenUrl and @ToAssistant;
 *   5. buildMessage/parseMessage round-trip re-parses with 0 errors.
 *
 * Run: npm run verify:openui   (exits non-zero on any failure)
 */
import { register } from "node:module";

register("./ts-hooks.mjs", import.meta.url);

const { createStreamingParser } = await import("@openuidev/react-lang");
const { buildResult, gradeOf } = await import("../src/lib/citation.ts");
const lib = await import("../src/lib/citation-openui-library.ts");

let failures = 0;
function check(name, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures += 1;
}

const checkFixture = (id, category, title, status, impact, effort, blocker) => ({
  id,
  category,
  title,
  status,
  detail: `Evidence for ${title}.`,
  fix: `Fix for ${title}.`,
  impact,
  effort,
  blocker,
});

const result = buildResult(
  "https://example.com/",
  "example.com",
  [
    checkFixture("noindex", "Indexability", "No noindex directive", "fail", 5, 1, true),
    checkFixture("robots", "Crawler access", "robots.txt allows AI/search bots", "warn", 5, 2, true),
    checkFixture("schema", "Structured data", "Schema.org markup present", "pass", 4, 3, true),
    checkFixture("metadata", "Metadata", "Title + meta description fit", "warn", 3, 1, false),
    checkFixture("headings", "Answer readiness", "One clear H1", "pass", 4, 3, false),
  ],
  { source: "real", finalUrl: "https://example.com/", httpStatus: 200, fetchedAt: "2026-12-20T00:00:00.000Z" },
);

const allPass = buildResult("https://example.com/", "example.com", [
  checkFixture("noindex", "Indexability", "No noindex directive", "pass", 5, 1, true),
]);

// 1. Programs parse clean.
for (const [name, r] of [["normal", result], ["all-pass (empty fix plan)", allPass]]) {
  const program = lib.resultToOpenUIProgram(r);
  const v = lib.validateProgram(program);
  check(`parser 0 errors (${name})`, v.ok && v.root === "CitationScreen",
    `${v.statementCount} statements, errors=${JSON.stringify(v.errors)}`);
  check(`no unresolved/orphaned (${name})`,
    v.unresolved.length === 0 && v.orphaned.length === 0,
    `unresolved=${v.unresolved} orphaned=${v.orphaned}`);
}

const program = lib.resultToOpenUIProgram(result);
check("program uses @GradeOf, @OpenUrl, @ReAudit, @ToAssistant",
  ["@GradeOf(", "@OpenUrl(", "@ReAudit(", "@ToAssistant("].every((s) => program.includes(s)));
check("program composes named child statements",
  /^root = CitationScreen\(header, \[cat1/.test(program) &&
    program.includes("blocker1 = BlockerItem(") &&
    program.includes("fix1 = FixPlanItem("));

// 2. Streaming: root+header first, then progressive children.
{
  const lines = program.split("\n");
  const sp = createStreamingParser(
    lib.citationBaseLibrary.toJSONSchema(),
    lib.citationBaseLibrary.root,
  );
  const at = (n) => sp.set(lines.slice(0, n).join("\n"), n === lines.length);
  const first = at(2);
  check("streaming: header renders from first 2 statements",
    first.root?.props.header?.typeName === "ScoreHeader" &&
      first.root.props.categories.length === 0);
  const mid = at(2 + result.categories.length);
  check("streaming: category cards arrive before blockers",
    mid.root.props.categories.length === result.categories.length &&
      mid.root.props.blockers.length === 0);
  const full = at(lines.length);
  check("streaming: complete program has 0 errors",
    full.meta.errors.length === 0 && full.meta.unresolved.length === 0);
}

// 3. @GradeOf == gradeOf at boundaries.
{
  const scores = [0, 39, 40, 54, 55, 69, 70, 79, 80, 89, 90, 100];
  check("@GradeOf matches gradeOf()",
    scores.every((s) => lib.GradeOf.fn({ score: s }) === gradeOf(s)),
    scores.map((s) => `${s}:${lib.GradeOf.fn({ score: s })}`).join(" "));
}

// 4. Generated prompts teach the whole library.
for (const [name, prompt] of [
  ["library.prompt()", lib.citationPrompt(program)],
  ["generateSystemPrompt()", lib.citationSystemPrompt(program)],
]) {
  const needles = [
    "CitationScreen(", "ScoreHeader(", "CategoryCard(", "BlockerItem(",
    "FixPlanItem(", "@GradeOf", "@ReAudit", "@OpenUrl", "@ToAssistant",
  ];
  check(`${name} covers components/function/actions`,
    needles.every((n) => prompt.includes(n)), `${prompt.length} chars`);
}

// 5. Stored-message round-trip.
{
  const message = lib.buildCitationMessage(result);
  const back = lib.parseCitationMessage(message);
  check("buildMessage/parseMessage round-trip re-parses clean",
    back.validation.ok && back.end === true &&
      back.attributes.app === "citation-screen" &&
      back.context?.host === "example.com",
    `${back.validation.statementCount} statements`);
}

console.log(failures === 0 ? "\nAll OpenUI checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
