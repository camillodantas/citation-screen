/**
 * Citation Screen MVP runs fully locally and deterministically in the
 * browser (see src/app/page.tsx): no AI model, no network, no API key.
 * The scaffold's OpenUI Cloud chat endpoint is therefore disabled in this
 * build instead of failing at build time on a missing THESYS_API_KEY.
 * Re-enabling the cloud path means restoring the LangGraph agent route
 * (src/agent.ts) and providing a key through the environment — never in code.
 */
export async function POST() {
  return Response.json(
    {
      error:
        "Local demo build: analysis runs deterministically in the browser. No chat backend, model or API key is used.",
    },
    { status: 501 },
  );
}
