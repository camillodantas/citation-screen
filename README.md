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

## Where OpenUI actually works

OpenUI renders the result screen; it is not just a theme wrapper
(`src/components/citation-screen-openui.tsx`):

1. `CitationScreen` is defined with **`defineComponent`** from
   `@openuidev/react-lang`, with a **Zod** props schema (host, score, grade,
   source, sourceNote, categories[], checks[]).
2. It is registered in a **`createLibrary`** library whose root component is
   `CitationScreen`.
3. For every audit, the app generates an **OpenUI Lang program** from the
   checks — `root = CitationScreen("example.com", 62, "D", "real", …)` —
   validates it with the official parser (`createParser` over
   `library.toJSONSchema()`), and renders it through the official
   **`<Renderer>`**. Score cards, tappable blockers and the fix plan on
   screen are that component executing.
4. If the program ever failed to parse/render, the same view renders
   directly as React, so the user never gets a blank screen.

The project was bootstrapped with the OpenUI CLI (`@openuidev/cli`); the
screen is additionally wrapped in the OpenUI Intelligent UI library's
`ThemeProvider` (`@openuidev/intelligent-ui-library`), and
`src/lib/library.ts` / `src/generated/spec.json` hold the scaffold's
generated library spec. The scaffold's OpenUI Cloud chat backend is disabled
in this build (`/api/chat` and `/api/frontend-token` return `501`), so the
app never depends on a key; the OpenUI Lang rendering above needs none.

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
npm run build        # next build
```

## Layout of the code

- `src/app/api/audit/route.ts` — real server-side fetch + SSRF guard + HTML
  parsing → checks. Start here for the audit.
- `src/components/citation-screen-openui.tsx` — OpenUI `defineComponent` +
  Zod schema + library + program generation + `<Renderer>`, with the React
  fallback view.
- `src/lib/citation.ts` — shared `Result`/`Check` shape and scoring.
- `src/app/page.tsx` — form, API call, labelled simulated fallback.
- `src/app/globals.css` — mobile-first styles, no framework.
- `src/app/layout.tsx` — metadata + shell (system fonts, no network fetch).
- `src/lib/library.ts`, `src/generated/spec.json` — OpenUI scaffold library
  entry point and generated spec.
- `src/agent.ts`, `src/components/cloud-chat.tsx` — scaffold OpenUI Cloud
  chat, intentionally not wired into this build.

## Limitations / next steps

- One page per audit; no crawl, persistence, accounts or sharing links.
- HTML parsing is dependency-free regex extraction, not a full DOM: enough
  for head metadata, headings, JSON-LD and text volume; exotic markup can
  fool it. No JavaScript execution — by design, that is the crawler view.
- robots.txt evaluation covers user-agent groups and Allow/Disallow
  longest-match for this path; `Crawl-delay`/sitemaps are not scored.
- Scores are a heuristic, not a calibrated citation predictor.
