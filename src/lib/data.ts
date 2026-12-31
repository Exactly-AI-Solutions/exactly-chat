import "server-only";
import { db } from "./supabase";
import type { EstablishedFact } from "./evidence-ledger";

/**
 * The tenant-scoped data-access seam (ADR-0004).
 *
 * This is the ONLY sanctioned path to read or write tenant-owned data. Every
 * method here injects the bound client's id, so nothing in this module can
 * touch another client's rows — the "you can't forget the filter" guarantee is
 * by construction, not by discipline. Obtain an instance via `dataForClient`;
 * never query `clients` / `conversations` / `messages` / `kb_chunks` directly
 * elsewhere.
 *
 * Resolving *which* client a request belongs to (API-key lookup) is a
 * deliberately cross-client operation and lives in the auth module (Phase 5),
 * not here — by the time you have a `ClientData`, the tenant is already known.
 */

/**
 * Whether this client can book meetings in-chat (the Calendly cue), parsed from
 * `widget_config.scheduler`. `enabled` gates the producer-side prompt
 * instruction; `provider` is informational for the widget. Absent = off.
 */
export type SchedulerConfig = {
  enabled: boolean;
  provider: string | null;
};

/**
 * Hybrid (dense + sparse + rerank) retrieval config, parsed from
 * `widget_config.retrieval`. Absent or `mode !== "hybrid_rerank"` keeps a
 * client on the legacy path (`config.retrieval` in `@/config`) untouched —
 * this is a per-client opt-in, not a global switch (ADR pending, 2026-09).
 */
export type RetrievalConfig = {
  mode: "hybrid_rerank" | "dense_legacy";
  candidatePoolSize: number;
  finalTopK: number;
  rerankCutoff: number;
  timeoutMs: number;
  breaker: { failureThreshold: number; windowMs: number; cooldownMs: number };
};

const DEFAULT_RETRIEVAL_CONFIG: RetrievalConfig = {
  mode: "dense_legacy",
  candidatePoolSize: 40,
  // Calibrated 2026-09-11/12 against 27 queries independent of the smoke/
  // blind sets (kb/comm-fit/test_1/comm-fit-reranker-calibration-plan-*.md):
  // p50=2268ms p95=2843ms max=4381ms for the full rerank pipeline (embed +
  // dense + sparse + rerank) at pool sizes of 49–75 candidates. timeoutMs
  // gives ~37% headroom over the observed max.
  finalTopK: 8,
  // Not applied by the current reranker (src/lib/retrieval/hybrid.ts,
  // 2026-09-12): the model lists only the candidates it judges relevant,
  // most-relevant-first, so inclusion in that list IS the cutoff — there is
  // no separate numeric score to threshold. Kept in the config shape for a
  // future mechanism (e.g. a cross-encoder reranker) that would use it.
  rerankCutoff: 0.35,
  timeoutMs: 6000,
  breaker: { failureThreshold: 3, windowMs: 30_000, cooldownMs: 60_000 },
};

/** Parse the `retrieval` block out of a client's widget_config jsonb. */
function parseRetrievalConfig(widgetConfig: unknown): RetrievalConfig {
  const raw = (widgetConfig as { retrieval?: unknown } | null)?.retrieval;
  if (!raw || typeof raw !== "object") return DEFAULT_RETRIEVAL_CONFIG;
  const r = raw as Partial<Record<keyof RetrievalConfig, unknown>>;
  const breakerRaw = (r.breaker ?? {}) as Partial<RetrievalConfig["breaker"]>;
  return {
    mode: r.mode === "hybrid_rerank" ? "hybrid_rerank" : "dense_legacy",
    candidatePoolSize:
      typeof r.candidatePoolSize === "number" ? r.candidatePoolSize : DEFAULT_RETRIEVAL_CONFIG.candidatePoolSize,
    finalTopK: typeof r.finalTopK === "number" ? r.finalTopK : DEFAULT_RETRIEVAL_CONFIG.finalTopK,
    rerankCutoff: typeof r.rerankCutoff === "number" ? r.rerankCutoff : DEFAULT_RETRIEVAL_CONFIG.rerankCutoff,
    timeoutMs: typeof r.timeoutMs === "number" ? r.timeoutMs : DEFAULT_RETRIEVAL_CONFIG.timeoutMs,
    breaker: {
      failureThreshold:
        typeof breakerRaw.failureThreshold === "number"
          ? breakerRaw.failureThreshold
          : DEFAULT_RETRIEVAL_CONFIG.breaker.failureThreshold,
      windowMs: typeof breakerRaw.windowMs === "number" ? breakerRaw.windowMs : DEFAULT_RETRIEVAL_CONFIG.breaker.windowMs,
      cooldownMs:
        typeof breakerRaw.cooldownMs === "number" ? breakerRaw.cooldownMs : DEFAULT_RETRIEVAL_CONFIG.breaker.cooldownMs,
    },
  };
}

/**
 * Which provider + model this client's chat and reranker calls use, parsed
 * from `widget_config.model`. Absent = the production default (Bedrock,
 * Sonnet 4.6 / Haiku 4.5 — the inference-profile IDs `src/lib/bedrock.ts`
 * requires). This is a per-client override, not a global switch: one client
 * (e.g. the 2026-10-26 Reunited runtime-guidance A/B/C test) can run a
 * different provider/model without moving any other client's live traffic.
 */
export type ModelConfig = {
  provider: "bedrock" | "anthropic";
  chatModel: string;
  rerankModel: string;
  /** Only meaningful when provider is "anthropic". Which Anthropic API key
   * to call with — "default" (ANTHROPIC_API_KEY) unless a client opts into
   * "secondary" (ANTHROPIC_API_KEY_2, e.g. Corgi, 2026-10-28) to keep its
   * usage/billing off the default key. See resolveChatModel/resolveRerankModel. */
  apiKey: "default" | "secondary";
};

const DEFAULT_MODEL_CONFIG: ModelConfig = {
  provider: "bedrock",
  chatModel: "us.anthropic.claude-sonnet-4-6",
  rerankModel: "us.anthropic.claude-haiku-4-5-20251001-v1:0",
  apiKey: "default",
};

/** Parse the `model` block out of a client's widget_config jsonb. */
function parseModelConfig(widgetConfig: unknown): ModelConfig {
  const raw = (widgetConfig as { model?: unknown } | null)?.model;
  if (!raw || typeof raw !== "object") return DEFAULT_MODEL_CONFIG;
  const m = raw as Partial<Record<keyof ModelConfig, unknown>>;
  return {
    provider: m.provider === "anthropic" ? "anthropic" : "bedrock",
    chatModel: typeof m.chatModel === "string" && m.chatModel ? m.chatModel : DEFAULT_MODEL_CONFIG.chatModel,
    rerankModel:
      typeof m.rerankModel === "string" && m.rerankModel ? m.rerankModel : DEFAULT_MODEL_CONFIG.rerankModel,
    apiKey: m.apiKey === "secondary" ? "secondary" : "default",
  };
}

/**
 * Reunited A/B/C/D test (2026-10-26, Foundation Spec approved by Mitch):
 * two Reunited-only overrides to the otherwise-shared prompt.ts behavior,
 * parsed from `widget_config` the same way as everything else above. Absent
 * on every other client (and absent on the "D" test row, which keeps today's
 * production behavior as the baseline) — both default to today's behavior.
 */

/** Replaces the default `## How to answer` bullet list verbatim, header kept. */
function parseHowToAnswerOverride(widgetConfig: unknown): string | null {
  const raw = (widgetConfig as { howToAnswerOverride?: unknown } | null)?.howToAnswerOverride;
  return typeof raw === "string" && raw.trim() ? raw : null;
}

/**
 * Whether the Exactly section's meeting-booking bullet ends with the
 * `[[SCHEDULE]]` marker ("marker", today's behavior everywhere) or the same
 * plain-language mechanic Reunited's own guidelines use ("plain" — the A/B/C
 * override, since Reunited's scheduler is off and its guidelines ban markers).
 */
function parseExactlyBookingStyle(widgetConfig: unknown): "marker" | "plain" {
  const raw = (widgetConfig as { exactlyBookingStyle?: unknown } | null)?.exactlyBookingStyle;
  return raw === "plain" ? "plain" : "marker";
}

/**
 * The `## Examples (voice reference)` header text. Reunited A/B/C/D test,
 * 2026-10-27 (Mitch, via Claude's catch): "(voice reference)" tells the model
 * to imitate the examples' voice, which contradicts B/C's framing line
 * ("do not copy the examples' wording"). B and C override this to the bare
 * "Examples"; A has no examples to contradict (so left at the default, same
 * as every other client); D keeps the original heading intentionally, since
 * D preserves today's production architecture.
 */
function parseExamplesHeading(widgetConfig: unknown): string {
  const raw = (widgetConfig as { examplesHeading?: unknown } | null)?.examplesHeading;
  return typeof raw === "string" && raw.trim() ? raw : "Examples (voice reference)";
}

/**
 * Replaces the Exactly section's "**The meeting**" heading/intro line
 * verbatim (A2, 2026-10-27 — disambiguates an Exactly meeting from a
 * Reunited booking when there are no canonicals to model the distinction).
 * Absent on every other client/config, which keeps today's fixed line.
 */
function parseExactlyMeetingNote(widgetConfig: unknown): string | null {
  const raw = (widgetConfig as { exactlyMeetingNote?: unknown } | null)?.exactlyMeetingNote;
  return typeof raw === "string" && raw.trim() ? raw : null;
}

/**
 * Marks the one tenant whose client is Exactly itself (ExactlyChat sales site,
 * 2026-12-31): prompt.ts then swaps the shared "About this assistant" section
 * for a short note, since the KB is the source for everything about Exactly.
 */
function parseExactlyIsClient(widgetConfig: unknown): boolean {
  return (widgetConfig as { exactlyIsClient?: unknown } | null)?.exactlyIsClient === true;
}

/**
 * Per-client floor for "embeddings" mode's cosine-similarity gate (route.ts,
 * `data.matchKbChunks`'s third argument). Absent = `config.retrieval.
 * similarityThreshold` (@/config), today's global 0.5 for every client.
 *
 * Added for Reunited production (2026-10-28) after a source-verification
 * check on the sweater-division/Marled facts (RC-021, RC-050): both are
 * directly self-described, unambiguous, "core"-tier facts, so the chatbot's
 * hedging on "do you do sweaters?" wasn't a thin-source problem — it was the
 * embedding for RC-021's dense, gauge/stitch-jargon phrasing scoring
 * 0.436-0.456 against a plain "do you do sweaters?" query, under the global
 * 0.5 floor. A reworded chunk only closed ~0.01 of that gap (measured), so
 * this is a retrieval-config fix, not a content fix. Scoped per client
 * rather than lowering the global default, so A/B/C/D/C8/A2's frozen
 * baseline (Mitch, 2026-10-28: "preserve... as our baseline") is untouched.
 */
function parseEmbeddingsSimilarityThreshold(widgetConfig: unknown): number | null {
  const raw = (widgetConfig as { embeddingsSimilarityThreshold?: unknown } | null)?.embeddingsSimilarityThreshold;
  return typeof raw === "number" && raw >= 0 && raw <= 1 ? raw : null;
}

/**
 * Per-client opt into the interim full-KB mode (ADR-0008 — the whole
 * `knowledgeBase` text, no embeddings/chunking) regardless of the global
 * `config.retrieval.mode`. Added for Corgi (2026-10-29, Mark's "full-KB
 * test" deployment rules) to sidestep the same similarity-threshold miss
 * diagnosed for Reunited's sweaters (parseEmbeddingsSimilarityThreshold,
 * above) by never gating retrieval on a score at all. Absent/false = today's
 * behavior (the global mode) for every other client, including Corgi's own
 * earlier embeddings-mode `kb_chunks`, which this leaves untouched but
 * unused while the flag is on.
 */
function parseFullKbMode(widgetConfig: unknown): boolean {
  const raw = (widgetConfig as { fullKbMode?: unknown } | null)?.fullKbMode;
  return raw === true;
}

/**
 * Per-client opt-in letting the API caller pick the Anthropic `effort` level
 * ("high" | "xhigh") per request, instead of leaving it at the provider's own
 * default. Added for Corgi (2026-10-30, Mark's high-vs-xhigh thinking test).
 * `claude-sonnet-5-5` is adaptive-thinking-only (no disable, no token budget —
 * see @ai-sdk/anthropic's docs), so `effort` is the only lever available; this
 * flag is how a client opts into letting a request choose it. Absent/false =
 * today's behavior (provider default, no override) for every other client.
 */
function parseAllowThinkingEffortOverride(widgetConfig: unknown): boolean {
  const raw = (widgetConfig as { allowThinkingEffortOverride?: unknown } | null)
    ?.allowThinkingEffortOverride;
  return raw === true;
}

/**
 * Per-client opt-in for the server-side unsolicited-demo-offer cap (2026-10-30,
 * Mitch's demo-offer limit — Corgi; made Corgi's permanent setting 2026-11-02
 * once Mitch ruled to enable it, which also retired the per-request override
 * this briefly had). See src/lib/demo-offer-guard.ts for the token/instruction
 * mechanics; route.ts reads/increments the running count (migration 0007)
 * only when this is on. Absent/false = today's behavior (no cap, no extra DB
 * round trip) for every other client.
 */
function parseDemoOfferLimit(widgetConfig: unknown): boolean {
  const raw = (widgetConfig as { demoOfferLimit?: unknown } | null)?.demoOfferLimit;
  return raw === true;
}

/**
 * Per-client opt-in for the evidence-continuity ledger (2026-10-31, Mitch's
 * fix for Hybrid's false retractions — see src/lib/evidence-ledger.ts and
 * migration 0008). Absent/false = today's behavior (no ledger read/write, no
 * extra prompt text, no extra DB round trip) for every other client,
 * including Corgi's own Full-KB arm, which doesn't need this.
 */
function parseEvidenceLedgerEnabled(widgetConfig: unknown): boolean {
  const raw = (widgetConfig as { evidenceLedgerEnabled?: unknown } | null)?.evidenceLedgerEnabled;
  return raw === true;
}

/**
 * Per-client opt-in for the third-person self-reference backstop (2026-11-02,
 * Mark's voice finding for Corgi — see src/lib/voice-guard.ts). Absent/false
 * = no scan, no extra generateText call, for every other client.
 */
function parseVoiceGuardEnabled(widgetConfig: unknown): boolean {
  const raw = (widgetConfig as { voiceGuardEnabled?: unknown } | null)?.voiceGuardEnabled;
  return raw === true;
}

/**
 * Per-client opt-in for the self-declared response-tier check (2026-11-02,
 * Matt's architecture for Mark's S14 over-explaining finding — see
 * src/lib/response-tier-guard.ts). Absent/false = no marker in the prompt,
 * no check, no extra generateText call, for every other client.
 */
function parseResponseTierGuardEnabled(widgetConfig: unknown): boolean {
  const raw = (widgetConfig as { responseTierGuardEnabled?: unknown } | null)
    ?.responseTierGuardEnabled;
  return raw === true;
}

/**
 * Per-client opt-in for the response-tier guard's CORRECTIVE rewrite,
 * separate from detection/diagnostics (2026-11-03, Mitch's v4 ruling: a 45.6%
 * overrun rate and disclosure-dropping rewrites on Corgi's round — declaring
 * and detecting overruns stays on for production-architecture diagnostics,
 * but acting on one does not, until the correction prompt is proven safe).
 * Absent/false = no rewrite call, even when responseTierGuardEnabled is on.
 */
function parseResponseTierCorrectionEnabled(widgetConfig: unknown): boolean {
  const raw = (widgetConfig as { responseTierCorrectionEnabled?: unknown } | null)
    ?.responseTierCorrectionEnabled;
  return raw === true;
}

export type ClientConfig = {
  id: string;
  name: string;
  allowedOrigins: string[];
  guidelines: string;
  qaSamples: string;
  knowledgeBase: string;
  scheduler: SchedulerConfig;
  retrieval: RetrievalConfig;
  model: ModelConfig;
  howToAnswerOverride: string | null;
  exactlyBookingStyle: "marker" | "plain";
  examplesHeading: string;
  exactlyMeetingNote: string | null;
  exactlyIsClient: boolean;
  embeddingsSimilarityThreshold: number | null;
  fullKbMode: boolean;
  allowThinkingEffortOverride: boolean;
  demoOfferLimit: boolean;
  evidenceLedgerEnabled: boolean;
  voiceGuardEnabled: boolean;
  responseTierGuardEnabled: boolean;
  responseTierCorrectionEnabled: boolean;
};

export type ConversationMessage = {
  role: "user" | "assistant";
  content: string;
};

export type KbMatch = {
  id: string;
  content: string;
  sourceFilename: string | null;
  sourcePage: number | null;
  similarity: number;
};

export type DenseCandidate = {
  id: string;
  content: string;
  sourceFilename: string | null;
  sourcePage: number | null;
  denseScore: number;
  denseRank: number;
};

export type SparseCandidate = {
  id: string;
  content: string;
  sourceFilename: string | null;
  sourcePage: number | null;
  sparseScore: number;
  sparseRank: number;
};

export type WidgetConfig = {
  openingBubbles: string[];
  chips: string[];
  scheduler: SchedulerConfig;
  /**
   * Fixed bot messages the widget shows without a model call (page openers,
   * limit messages, the Contact opener), keyed by opener id. The chat route
   * saves the text as a bot turn when a request names the id (EXA-21), so
   * the model knows which message the visitor is answering. The text lives
   * here, never in the request: a client can only pick from this list.
   */
  openers: Record<string, string>;
};

export const OPENER_ID_PATTERN = /^[a-z0-9_-]{1,64}$/;

/** Parse `widget_config.openers`: valid ids with non-empty string text only. */
function parseOpeners(widgetConfig: unknown): Record<string, string> {
  const raw = (widgetConfig as { openers?: unknown } | null)?.openers;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [id, text] of Object.entries(raw)) {
    if (OPENER_ID_PATTERN.test(id) && typeof text === "string" && text.trim()) {
      out[id] = text.trim();
    }
  }
  return out;
}

/** Parse the `scheduler` block out of a client's widget_config jsonb. */
function parseScheduler(widgetConfig: unknown): SchedulerConfig {
  const raw = (widgetConfig as { scheduler?: unknown } | null)?.scheduler;
  if (!raw || typeof raw !== "object") return { enabled: false, provider: null };
  const s = raw as { enabled?: unknown; provider?: unknown };
  return {
    enabled: s.enabled === true,
    provider: typeof s.provider === "string" ? s.provider : null,
  };
}

export class ClientData {
  constructor(private readonly clientId: string) {}

  /**
   * The client's config: Domain Whitelist + wholesale prompt content, plus the
   * scheduler capability (from widget_config) since it gates a prompt section.
   */
  async getClient(): Promise<ClientConfig | null> {
    const { data, error } = await db()
      .from("clients")
      .select(
        "id, name, allowed_origins, guidelines, qa_samples, knowledge_base, widget_config",
      )
      .eq("id", this.clientId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      id: data.id,
      name: data.name,
      allowedOrigins: data.allowed_origins ?? [],
      guidelines: data.guidelines ?? "",
      qaSamples: data.qa_samples ?? "",
      knowledgeBase: data.knowledge_base ?? "",
      scheduler: parseScheduler(data.widget_config),
      retrieval: parseRetrievalConfig(data.widget_config),
      model: parseModelConfig(data.widget_config),
      howToAnswerOverride: parseHowToAnswerOverride(data.widget_config),
      exactlyBookingStyle: parseExactlyBookingStyle(data.widget_config),
      examplesHeading: parseExamplesHeading(data.widget_config),
      exactlyMeetingNote: parseExactlyMeetingNote(data.widget_config),
      exactlyIsClient: parseExactlyIsClient(data.widget_config),
      embeddingsSimilarityThreshold: parseEmbeddingsSimilarityThreshold(data.widget_config),
      fullKbMode: parseFullKbMode(data.widget_config),
      allowThinkingEffortOverride: parseAllowThinkingEffortOverride(data.widget_config),
      demoOfferLimit: parseDemoOfferLimit(data.widget_config),
      evidenceLedgerEnabled: parseEvidenceLedgerEnabled(data.widget_config),
      voiceGuardEnabled: parseVoiceGuardEnabled(data.widget_config),
      responseTierGuardEnabled: parseResponseTierGuardEnabled(data.widget_config),
      responseTierCorrectionEnabled: parseResponseTierCorrectionEnabled(data.widget_config),
    };
  }

  /**
   * The client's widget opening config (bubbles + chips). Degrades to empty if
   * the widget_config column isn't present yet (pre-migration 0004), so the
   * demo still works without an opening.
   */
  async getWidgetConfig(): Promise<WidgetConfig> {
    const { data, error } = await db()
      .from("clients")
      .select("widget_config")
      .eq("id", this.clientId)
      .maybeSingle();
    if (error) {
      return { openingBubbles: [], chips: [], scheduler: { enabled: false, provider: null }, openers: {} };
    }
    const cfg = (data?.widget_config ?? {}) as Partial<WidgetConfig>;
    return {
      openingBubbles: Array.isArray(cfg.openingBubbles) ? cfg.openingBubbles : [],
      chips: Array.isArray(cfg.chips) ? cfg.chips : [],
      scheduler: parseScheduler(data?.widget_config),
      openers: parseOpeners(data?.widget_config),
    };
  }

  /** Mint a new conversation for this client; returns its unguessable id. */
  async createConversation(): Promise<string> {
    const { data, error } = await db()
      .from("conversations")
      .insert({ client_id: this.clientId })
      .select("id")
      .single();
    if (error) throw error;
    return data.id as string;
  }

  /** True only if the conversation exists AND belongs to this client. */
  async conversationExists(conversationId: string): Promise<boolean> {
    const { data, error } = await db()
      .from("conversations")
      .select("id")
      .eq("id", conversationId)
      .eq("client_id", this.clientId)
      .maybeSingle();
    if (error) throw error;
    return Boolean(data);
  }

  /** Full message history for a conversation, oldest first. */
  async listMessages(conversationId: string): Promise<ConversationMessage[]> {
    const { data, error } = await db()
      .from("messages")
      .select("role, content")
      .eq("conversation_id", conversationId)
      .eq("client_id", this.clientId)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return (data ?? []) as ConversationMessage[];
  }

  /** Append one message and bump the conversation's freshness. */
  async appendMessage(
    conversationId: string,
    role: "user" | "assistant",
    content: string,
  ): Promise<void> {
    const insert = await db().from("messages").insert({
      conversation_id: conversationId,
      client_id: this.clientId,
      role,
      content,
    });
    if (insert.error) throw insert.error;

    const touch = await db()
      .from("conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", conversationId)
      .eq("client_id", this.clientId);
    if (touch.error) throw touch.error;
  }

  /** The conversation's running unsolicited-demo-offer count (migration 0007). */
  async getUnsolicitedDemoOfferCount(conversationId: string): Promise<number> {
    const { data, error } = await db()
      .from("conversations")
      .select("unsolicited_demo_offers")
      .eq("id", conversationId)
      .eq("client_id", this.clientId)
      .single();
    if (error) throw error;
    return data.unsolicited_demo_offers as number;
  }

  /** Atomically bump the count — see increment_demo_offer_count (migration 0007). */
  async incrementUnsolicitedDemoOfferCount(conversationId: string): Promise<void> {
    const { error } = await db().rpc("increment_demo_offer_count", {
      p_conversation_id: conversationId,
      p_client_id: this.clientId,
    });
    if (error) throw error;
  }

  /** The conversation's compact ledger of retrieval-only facts the model has
   * marked as established (migration 0008) — see evidence-ledger.ts. */
  async getEstablishedFacts(conversationId: string): Promise<EstablishedFact[]> {
    const { data, error } = await db()
      .from("conversations")
      .select("established_facts")
      .eq("id", conversationId)
      .eq("client_id", this.clientId)
      .single();
    if (error) throw error;
    return (data.established_facts ?? []) as EstablishedFact[];
  }

  /** Persist the ledger's new value as a whole. The caller (route.ts) already
   * holds this turn's starting ledger (read via getEstablishedFacts above)
   * and computes the merge/removal with evidence-ledger.ts's pure functions
   * before calling this — one write, no extra read here. Each conversation
   * is processed one turn at a time by a single request, so this doesn't
   * need the atomic-RPC treatment the demo-offer counter needed for its
   * concurrent-tab case. */
  async setEstablishedFacts(conversationId: string, facts: EstablishedFact[]): Promise<void> {
    const { error } = await db()
      .from("conversations")
      .update({ established_facts: facts })
      .eq("id", conversationId)
      .eq("client_id", this.clientId);
    if (error) throw error;
  }

  /** Tenant-scoped similarity search over this client's Knowledge Base. */
  async matchKbChunks(
    queryEmbedding: number[],
    matchCount: number,
    similarityThreshold: number,
  ): Promise<KbMatch[]> {
    const { data, error } = await db().rpc("match_kb_chunks", {
      p_client_id: this.clientId,
      p_query_embedding: queryEmbedding,
      p_match_count: matchCount,
      p_similarity_threshold: similarityThreshold,
    });
    if (error) throw error;
    type Row = {
      id: string;
      content: string;
      source_filename: string | null;
      source_page: number | null;
      similarity: number;
    };
    return ((data ?? []) as Row[]).map((r) => ({
      id: r.id,
      content: r.content,
      sourceFilename: r.source_filename,
      sourcePage: r.source_page,
      similarity: r.similarity,
    }));
  }

  /**
   * Dense candidate generation for hybrid retrieval (0005): cosine similarity,
   * gated only by a low sanity floor (not a precision floor — see 0005's
   * header). Precision comes from the reranker/RRF ordering applied by the
   * caller, not this query.
   */
  async matchDenseCandidates(
    queryEmbedding: number[],
    candidateCount: number,
    minSimilarity = 0.15,
  ): Promise<DenseCandidate[]> {
    const { data, error } = await db().rpc("match_kb_chunks_dense_candidates", {
      p_client_id: this.clientId,
      p_query_embedding: queryEmbedding,
      p_candidate_count: candidateCount,
      p_min_similarity: minSimilarity,
    });
    if (error) throw error;
    type Row = {
      id: string;
      content: string;
      source_filename: string | null;
      source_page: number | null;
      dense_score: number;
      dense_rank: number;
    };
    return ((data ?? []) as Row[]).map((r) => ({
      id: r.id,
      content: r.content,
      sourceFilename: r.source_filename,
      sourcePage: r.source_page,
      denseScore: r.dense_score,
      denseRank: r.dense_rank,
    }));
  }

  /** Sparse candidate generation for hybrid retrieval (0005): Postgres full-text search. */
  async matchSparseCandidates(queryText: string, candidateCount: number): Promise<SparseCandidate[]> {
    const { data, error } = await db().rpc("match_kb_chunks_sparse_candidates", {
      p_client_id: this.clientId,
      p_query_text: queryText,
      p_candidate_count: candidateCount,
    });
    if (error) throw error;
    type Row = {
      id: string;
      content: string;
      source_filename: string | null;
      source_page: number | null;
      sparse_score: number;
      sparse_rank: number;
    };
    return ((data ?? []) as Row[]).map((r) => ({
      id: r.id,
      content: r.content,
      sourceFilename: r.source_filename,
      sourcePage: r.source_page,
      sparseScore: r.sparse_score,
      sparseRank: r.sparse_rank,
    }));
  }
}

export function dataForClient(clientId: string): ClientData {
  return new ClientData(clientId);
}
