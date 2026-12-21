# Citation Screen

Paste a URL. Get the screen an AI crawler sees: score cards, blockers and a
tap-through fix plan — no wall of text.

Built for the OpenUI Buildathon (Burn The Chat), Application track.

## Honest scope — read this first

This is a **local, deterministic demo**. It:

- never fetches the pasted page,
- never calls an AI model or any network service,
- needs **no API key** to build or run.

Checks are simulated from parsing the URL string only (protocol, host, path,
query) plus a stable hash of it, so the same URL always renders the same
screen. A few signals are genuinely parsed from the URL (HTTPS vs HTTP, query
parameters, slug shape); the rest (noindex, robots.txt, canonical, schema,
headings, metadata, rendering) are clearly labelled **"Simulated demo check"**
in the UI.

It demonstrates the technical-readiness screen for **one page**. It does
**not** measure real citations in any AI engine. Measured, not promised.

## What you get on screen

1. **Readiness score** — overall grade A–F plus per-category score cards
   (Indexability, Crawler access, Canonical & URL, Structured data,
   Answer readiness, Metadata).
2. **Blockers** — noindex, robots.txt, canonical and schema as tappable
   items: tap to see what it means, how to fix it, and tick it into your plan.
3. **Fix plan** — every non-passing check ordered by impact per unit of
   effort, with impact/effort dots.

States included: empty (example pre-filled), loading, error (invalid URL)
and success. Mobile-first (verified 360px / 390px / 1280px, no horizontal
overflow, touch targets ≥ 48px).

## OpenUI usage

The project was bootstrapped with the OpenUI CLI (`@openuidev/cli`) and the
screen is wrapped in the OpenUI Intelligent UI library's `ThemeProvider`
(`@openuidev/intelligent-ui-library`) — the same component library the
scaffold's chat answers render with (`src/lib/library.ts` re-exports its
`library` and `promptOptions`, and `src/generated/spec.json` holds the
generated spec).

The scaffold's OpenUI Cloud chat backend is **disabled in this build**
(`/api/chat` and `/api/frontend-token` return `501` with an explanation), so
the demo never depends on a key or the network. Re-enabling the cloud path
means restoring the LangGraph agent route (`src/agent.ts`) and providing a
key through the environment — never in code, never in the repo.

## Run it

Requires Node.js 20+ (built and verified on Node 24).

```bash
npm install
npm run build
npm run start        # http://localhost:3000
```

For development: `npm run dev`. Note the scaffold's `predev` script runs
`openui generate` to refresh `src/generated/spec.json` from
`src/lib/library.ts`; the production build does not need it.

Checks:

```bash
npm run typecheck    # tsc --noEmit
npm run lint         # eslint (0 errors; warnings only in untouched scaffold files)
```

## Layout of the code

- `src/app/page.tsx` — the whole Citation Screen: URL parsing, deterministic
  demo checks, score/blockers/fix-plan UI. Start here.
- `src/app/globals.css` — mobile-first styles, no framework.
- `src/app/layout.tsx` — metadata + shell (system fonts, no network fetch).
- `src/lib/library.ts`, `src/generated/spec.json` — OpenUI component library
  entry point and generated spec from the scaffold.
- `src/agent.ts`, `src/components/cloud-chat.tsx` — scaffold OpenUI Cloud
  chat, intentionally not wired into this local-demo build.

## Limitations / next steps

- Real checks would fetch the page server-side (robots.txt, headers, HTML,
  JSON-LD) and replace the simulated statuses one by one — the screen,
  scoring and fix-plan ordering are already shaped for that.
- No persistence, accounts or sharing links in this build.
- Scores are a demo heuristic (impact-weighted pass/warning/blocker), not a
  calibrated ranking or citation predictor.
