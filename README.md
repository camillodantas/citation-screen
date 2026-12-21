# Citation Screen

Paste a URL. Get the screen an AI crawler sees: score cards, blockers and a
tap-through fix plan — no wall of text.

Built for the OpenUI Buildathon (Burn The Chat), Application track.

**Live demo:** https://citation.camillodantas.com/

## Honest scope — read this first

This is a **real, server-side audit of one public page**. When you tap
Analyze, the browser POSTs the URL to `/api/audit`, which fetches the page
(plus `/robots.txt` and `/llms.txt` on the same origin), parses the HTML and
headers that actually come back, and returns evidence-backed checks. No AI
model is called and no API key is needed.

It demonstrates the technical-readiness screen for **one page**. It does
**not** measure real citations in any AI engine, and the score is a
heuristic (impact-weighted pass/warning/blocker), not a ranking or citation
predictor. Measured, not promised.

**Simulated fallback, labelled:** only if the real fetch fails (site down,
timeout, blocked, non-public URL) does the UI fall back to deterministic
simulated checks derived from the URL string. That screen is banner-labelled
"Simulated fallback" with the failure reason, and every simulated check says
"Simulated demo check". The API response carries `source: "real"`; the
fallback carries `source: "simulated"` — the two are never blended silently.

## What the real audit checks

Parsed from the fetched response (`src/app/api/audit/route.ts`):

- HTTP status + redirect chain, final URL, HTTPS
- `noindex` in robots meta tag **and** `X-Robots-Tag` header
- `robots.txt` rules for AI/search bots (GPTBot, OAI-SearchBot, ChatGPT-User,
  ClaudeBot, Claude-User, PerplexityBot, Google-Extended, CCBot, Bytespider,
  Meta-ExternalAgent, Googlebot, Bingbot) with Allow/Disallow longest-match
- `/llms.txt` presence and usability
- Canonical (self-referencing vs elsewhere vs missing)
- JSON-LD `@type`s found (invalid blocks counted)
- H1/H2/H3 counts and H1 text
- Title + meta description with lengths, Open Graph completeness
- `<html lang>` + viewport meta
- Author/date evidence (meta, JSON-LD dates, `<time datetime>`)
- Visible word count + text/HTML ratio of the initial HTML (JS-wall signal)
- URL slug shape

Each check returns the shared `Result` shape (`src/lib/citation.ts`):
`url, host, score, grade, checks[], categories[]`, plus `source`,
`finalUrl`, `httpStatus`, `fetchedAt` for real audits.

### SSRF guard

`/api/audit` only fetches public pages: http/https only, default ports
(80/443) only, no URL credentials, no localhost/`.local`/`.internal`
hostnames, and **every** DNS answer — re-checked on every redirect hop
(max 5) — must be a public IP (private, loopback, link-local, CGNAT,
multicast, reserved and documentation ranges are rejected, IPv4 and IPv6,
including IPv4-mapped IPv6). 8s timeout per request; bodies capped at
1.5 MB (page) / 256 KB (robots.txt, llms.txt) and streamed, not buffered
unbounded. Behind fake-IP DNS (198.18.0.0/15 answers), the real addresses are verified over DNS-over-HTTPS and must be public — the range is never simply allowed. Known residual: DNS-rebinding TOCTOU between validation and
connect is not fully eliminated without IP pinning — noted, not hidden.

## OpenUI showcase — where OpenUI actually works

OpenUI renders the result screen; it is not just a theme wrapper. The
library spec is shared, renderer-free code
(`src/lib/citation-openui-library.ts`, built on `@openuidev/lang-core` so
the server can import it too); the browser injects the real React
renderers (`src/components/citation-screen-openui.tsx`). Every feature
below is exercised by the live screen and checked by
`npm run verify:openui` (`scripts/verify-openui.mjs`, official parser,
0 errors) unless noted.

| OpenUI feature | How it is used here | Where |
| --- | --- | --- |
| `defineComponent` + Zod props | Five components: `CitationScreen` (root) composing `ScoreHeader`, `CategoryCard`, `BlockerItem`, `FixPlanItem` via `.ref` child schemas | spec `citation-openui-library.ts:121-169`; renderers `citation-screen-openui.tsx:371-468` |
| `createLibrary` + `componentGroups` | One library, root `CitationScreen`, grouped with composition notes that land in the generated prompt | `citation-openui-library.ts:171-203` |
| `library.extend()` | The shared spec gets its React renderers by overriding each component — same schemas/descriptions the prompt and parser see | `citation-screen-openui.tsx:473-479` |
| OpenUI Lang program, named statements | Each audit becomes a root-first program (`root = CitationScreen(header, [cat1, …], [blocker1, …], [fix1, …], …)`) so references resolve progressively | `citation-openui-library.ts:291-312` |
| `createParser` validation | Every generated program is parsed against `library.toJSONSchema()` before rendering; parse/render failure falls back to the same views as plain React | `citation-openui-library.ts:315-331`; fallback `citation-screen-openui.tsx:325-363` |
| Streaming `Renderer` (`isStreaming`) | The program streams into `<Renderer>` statement by statement (~35 ms apart): header first, then cards, blockers, fix plan. Instant under `prefers-reduced-motion`; `useIsStreaming()` drives `aria-busy` | `citation-screen-openui.tsx:453, 505-566` |
| `defineFunction` — `@GradeOf(score)` | Grades are computed **inside the program**, never passed as literals; the function wraps the audit's own `gradeOf()` so they cannot drift | `citation-openui-library.ts:48-59` |
| `action()` props + `useTriggerAction` | `ScoreHeader` buttons carry action props from the program and fire them through `useTriggerAction` | `citation-openui-library.ts:76-82`; `citation-screen-openui.tsx:384-412` |
| Built-in steps `@OpenUrl` / `@ToAssistant` | "Open audited page" opens the audited URL (http/https only, `noopener`); "Ask about blockers" records the assistant message visibly — chat is disabled in this build, and the UI says so instead of pretending | program `citation-openui-library.ts:301`; handling `citation-screen-openui.tsx:567-586` |
| `defineAction` — custom `@ReAudit(url)` | "Re-audit" is a library-defined action step delivered to `onAction` as `{ type: "ReAudit", params: { url } }`; the page re-runs the real server-side audit | `citation-openui-library.ts:62-69`; `src/app/page.tsx:319-324` |
| `Renderer` `onAction` / `onError` | Host handling for every action event; non-warning render errors switch to the React fallback | `citation-screen-openui.tsx:567-592` |
| `library.prompt()` + `generateSystemPrompt()` | The generated prompt a model would need to emit this UI, with a real example program — served at `GET /api/openui-prompt` and shown in the on-screen "For developers" box | `citation-openui-library.ts:340-355`; `src/app/api/openui-prompt/route.ts`; `citation-screen-openui.tsx:612-631` |
| `buildMessage` / `parseMessage` | "Copy result as OpenUI message" copies a storable message (program + provenance context); the copy handler reads it back with `parseMessage` and re-parses it, reporting statements/errors | `citation-openui-library.ts:359-379`; `citation-screen-openui.tsx:539-556` |

**Honestly not used:** OpenUI Gateway / Cloud chat (no API key in this
build; `/api/chat` and `/api/frontend-token` return `501`, and
`@ToAssistant` is recorded, not sent), `Query()`/`Mutation()` tool calls
(the audit is a plain server fetch, not a model tool), reactive
`$variable` bindings (the "add to plan" toggle is ordinary React context
shared across the Renderer tree), and the scaffold's Intelligent UI
component library beyond its `ThemeProvider` shell. No AI model is called
anywhere in the audit path.

## What you get on screen

1. **Readiness score** — overall grade A–F plus per-category score cards
   (Indexability, Crawler access, Canonical & URL, Structured data,
   Answer readiness, Metadata), with a provenance banner (real fetch URL /
   HTTP status / time, or simulated-fallback reason).
2. **Blockers** — HTTP status, noindex, robots.txt, canonical and schema as
   tappable items: tap to see the measured evidence, how to fix it, and tick
   it into your plan.
3. **Fix plan** — every non-passing check ordered by impact per unit of
   effort, with impact/effort dots.

States included: empty (example pre-filled), loading, error (invalid URL)
and success. Mobile-first (360px / 390px / 1280px, no horizontal overflow,
touch targets ≥ 48px).

## Run it

Requires Node.js 20+ (built and verified on Node 24). The audit needs
outbound network access to the audited site.

```bash
npm install
npm run build
npm run start        # http://localhost:3000
```

For development: `npm run dev`. Note the scaffold's `predev` script runs
`openui generate` to refresh `src/generated/spec.json` from
`src/lib/library.ts`; the production build does not need it.

Try the API directly:

```bash
curl -s -X POST localhost:3000/api/audit \
  -H 'content-type: application/json' \
  -d '{"url":"https://example.com/"}'
```

Checks:

```bash
npm run typecheck    # tsc --noEmit
npm run lint         # eslint
npm run verify:openui # official-parser checks on generated programs
npm run build        # next build
```

## Layout of the code

- `src/app/api/audit/route.ts` — real server-side fetch + SSRF guard + HTML
  parsing → checks. Start here for the audit.
- `src/lib/citation-openui-library.ts` — the shared OpenUI library spec
  (components, `@GradeOf`, `@ReAudit`, program/prompt/message builders),
  imported by browser, server route and verify script alike.
- `src/components/citation-screen-openui.tsx` — React renderers injected
  via `library.extend()`, streaming `<Renderer>`, action handling,
  copy-as-message, developers box, React fallback view.
- `src/app/api/openui-prompt/route.ts` — generated library prompt +
  example program + parser validation as JSON.
- `scripts/verify-openui.mjs` — parser/streaming/prompt/message checks
  against the real spec (`npm run verify:openui`).
- `src/lib/citation.ts` — shared `Result`/`Check` shape and scoring.
- `src/app/page.tsx` — form, API call, labelled simulated fallback.
- `src/app/globals.css` — mobile-first styles, no framework.
- `src/app/layout.tsx` — metadata + shell (system fonts, no network fetch).
- `src/lib/library.ts`, `src/generated/spec.json` — OpenUI scaffold library
  entry point and generated spec.
- `src/agent.ts`, `src/components/cloud-chat.tsx` — scaffold OpenUI Cloud
  chat, intentionally not wired into this build.

## Limitations / next steps

- One page per audit; no crawl, persistence or accounts. Sharing is the
  copy-as-OpenUI-message button (a storable program + context), not a link.
- HTML parsing is dependency-free regex extraction, not a full DOM: enough
  for head metadata, headings, JSON-LD and text volume; exotic markup can
  fool it. No JavaScript execution — by design, that is the crawler view.
- robots.txt evaluation covers user-agent groups and Allow/Disallow
  longest-match for this path; `Crawl-delay`/sitemaps are not scored.
- Scores are a heuristic, not a calibrated citation predictor.
