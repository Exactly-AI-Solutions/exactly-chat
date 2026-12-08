/**
 * Central configuration.
 *
 * `env` reads process.env by the exact variable names in `.env`. Access secrets
 * through `requireEnv` at point-of-use so a missing var fails loudly where it
 * matters, not silently at import time.
 *
 * `config` holds tunables (model, thinking, retrieval) so tuning needs no code
 * change beyond this file — see ROADMAP.md Phase 0 and ADR-0005/0006.
 */

export const env = {
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,
  // Second Anthropic key, opt-in per client via widget_config.model.apiKey
  // ("secondary") — e.g. Corgi (2026-10-28), to keep its usage/billing off
  // the default key. Absent = every other client keeps using the default.
  anthropicApiKey2: process.env.ANTHROPIC_API_KEY_2,
  // Bedrock API key (bearer-token auth, not AWS SigV4 — AI SDK's recommended
  // path). bedrockRegion defaults to us-east-1 at point of use if unset.
  bedrockApiKey: process.env.BEDROCK_API_KEY,
  bedrockRegion: process.env.AWS_REGION,
  openaiApiKey: process.env.OPENAI_API_KEY,
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  supabasePublishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  // Server-side only. Bypasses RLS by design; the data-access seam enforces
  // client_id isolation instead (ADR-0004). Never expose to the browser.
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY,
  langfuseSecretKey: process.env.LANGFUSE_SECRET_KEY,
  langfusePublicKey: process.env.LANGFUSE_PUBLIC_KEY,
  langfuseBaseUrl: process.env.LANGFUSE_BASE_URL,
  // Gates the `x-retrieval-debug` response header (hybrid retrieval
  // introspection for capture/eval tooling). Not required — absent, the
  // header never appears, so ordinary widget traffic is unaffected either way.
  debugRetrievalToken: process.env.DEBUG_RETRIEVAL_TOKEN,
} as const;

export function requireEnv(name: keyof typeof env): string {
  const value = env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * Retrieval mode (ADR-0008):
 *  - "embeddings": designed path — embed the query, similarity-search kb_chunks.
 *  - "full-kb":    interim — inject the client's whole knowledge_base text into
 *                  the prompt, no OpenAI. Switch back to "embeddings" when
 *                  credits return; the embeddings path is already built.
 */
export type RetrievalMode = "full-kb" | "embeddings";

export const config = {
  chat: {
    // 2026-10-26: the model/provider moved to a per-client override
    // (ModelConfig in src/lib/data.ts, parsed from widget_config.model,
    // resolved via src/lib/model.ts) so one client's test run can switch
    // providers without moving everyone else's live traffic. The production
    // default (Bedrock, Sonnet 4.6) now lives there, not here — this `model`
    // field is unused; thinking/effort are not yet wired into the streamText/
    // generateText calls in route.ts (pre-existing, not part of this change).
    thinking: "disabled",
    effort: "low",
  },
  embedding: {
    // ADR-0003: OpenAI text-embedding-3-small, 1536 dims. Ingestion and query
    // embedding MUST use the same model or retrieval silently degrades.
    model: "text-embedding-3-small",
    dimensions: 1536,
  },
  retrieval: {
    mode: "embeddings" as RetrievalMode,
    // Used only in "embeddings" mode. Tunable against real KBs (ADR-0005).
    topK: 8,
    similarityThreshold: 0.5,
  },
};
