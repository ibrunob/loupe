import "server-only";

/** Reads a program's execution trace and finds where it goes wrong: needs careful reasoning. */
export const TUTOR_MODEL = "anthropic/claude-sonnet-5.5";
/** Writes short practice programs: fast and inexpensive. */
export const DRILL_MODEL = "anthropic/claude-haiku-5.5";

/** True when the AI Gateway can authenticate: an API key locally, OIDC on Vercel. */
export function aiConfigured(): boolean {
  return Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL);
}

export const unavailable = () =>
  Response.json({ error: "The AI tutor is not set up for this deployment. Loupe's built-in hints still work." }, { status: 503 });
