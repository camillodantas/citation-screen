/**
 * Local demo build: there is no OpenUI Cloud storage plane to mint a token
 * for, and no API key is required to build or run Citation Screen.
 */
export async function POST() {
  return Response.json(
    {
      error:
        "Local demo build: no cloud storage, token or API key is used.",
    },
    { status: 501 },
  );
}
