/**
 * GET /api/openui-prompt — the generated OpenUI library prompt.
 *
 * Proves the Citation Screen library is model-emittable: `prompt` is
 * library.prompt() and `systemPrompt` is generateSystemPrompt() over
 * library.toSpec(), both generated from the same spec the browser renders
 * (src/lib/citation-openui-library.ts). `exampleProgram` is a real program
 * built from labelled example data, with its official-parser validation
 * (0 errors) attached. No model is called and no key is needed; the
 * OpenUI Gateway/chat backend stays disabled in this build.
 */
import { buildResult } from "@/lib/citation";
import {
  buildCitationMessage,
  citationPrompt,
  citationSystemPrompt,
  parseCitationMessage,
  resultToOpenUIProgram,
  validateProgram,
} from "@/lib/citation-openui-library";

/** Labelled example data (not a live audit) so the example program is
 * stable and honest about being an example. */
const exampleResult = buildResult(
  "https://example.com/",
  "example.com",
  [
    {
      id: "noindex",
      category: "Indexability",
      title: "No noindex directive",
      status: "pass",
      detail: "Example check: no noindex meta tag or X-Robots-Tag header.",
      fix: "Keep it that way; re-check after template changes.",
      impact: 5,
      effort: 1,
      blocker: true,
    },
    {
      id: "schema",
      category: "Structured data",
      title: "Schema.org markup present",
      status: "fail",
      detail: "Example check: no JSON-LD found in the initial HTML.",
      fix: "Add JSON-LD matching the visible content and validate it.",
      impact: 4,
      effort: 3,
      blocker: true,
    },
    {
      id: "metadata",
      category: "Metadata",
      title: "Title + meta description fit",
      status: "warn",
      detail: "Example check: title present, meta description missing.",
      fix: "Write a description that answers, not teases, in ~155 chars.",
      impact: 3,
      effort: 1,
    },
  ],
  { source: "simulated", fallbackReason: "labelled example data" },
);

export async function GET() {
  const exampleProgram = resultToOpenUIProgram(exampleResult);
  const exampleMessage = buildCitationMessage(exampleResult);
  const roundTrip = parseCitationMessage(exampleMessage);
  return Response.json({
    library: "citation-screen",
    root: "CitationScreen",
    components: [
      "CitationScreen",
      "ScoreHeader",
      "CategoryCard",
      "BlockerItem",
      "FixPlanItem",
    ],
    functions: ["@GradeOf(score)"],
    actions: ["@OpenUrl(url)", "@ToAssistant(message)", "@ReAudit(url)"],
    prompt: citationPrompt(exampleProgram),
    systemPrompt: citationSystemPrompt(exampleProgram),
    exampleProgram,
    exampleValidation: validateProgram(exampleProgram),
    exampleMessage,
    exampleMessageRoundTrip: {
      attributes: roundTrip.attributes,
      context: roundTrip.context,
      end: roundTrip.end,
      validation: roundTrip.validation,
    },
    note: "Generated from the library spec; no model called, no API key needed. OpenUI Gateway/chat is disabled in this build. The screen measures technical readiness of one page and never promises an AI citation.",
  });
}
