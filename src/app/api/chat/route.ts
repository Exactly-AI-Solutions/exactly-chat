import { generateText, streamText, type ModelMessage, type SystemModelMessage } from "ai";
import { config, env } from "@/config";
import { resolveChatModel } from "@/lib/model";
import { dataForClient, OPENER_ID_PATTERN, type KbMatch } from "@/lib/data";
import { embedQuery } from "@/lib/embedding";
import { applyLabelGuard, findBannedPhrases, getOutputGuard } from "@/lib/illustrative-guard";
import {
  demoOfferCapReachedInstruction,
  demoOfferStyle,
  demoOfferViolationCorrection,
  meetingOfferCapReachedInstruction,
  meetingOfferViolationCorrection,
  hasDemoOfferToken,
  stripDemoOfferToken,
  withDemoOfferMarkerContract,
} from "@/lib/demo-offer-guard";
import {
  establishedFactMarkerContract,
  establishedFactsBlock,
  mergeEstablishedFacts,
  parseEstablishedFactIds,
  parseSupersededFactIds,
  resolveEstablishedFacts,
  stripEvidenceLedgerTokens,
} from "@/lib/evidence-ledger";
import { buildSystemPromptParts, CHIP_TAP_PREFIX, formatChunks } from "@/lib/prompt";
import { navigationEventInput, pageChangeRetrievalQuery, pageChangeTurn, parseCurrentPage, parsePageChange, currentPageNote, type PageChange } from "@/lib/page-change";
import { retrieveHybrid, type HybridResult } from "@/lib/retrieval/hybrid";
import { stripScheduleToken, stripScheduleTokenForDisplay } from "@/lib/scheduler";
import { hasThirdPersonSelfReference, voiceCorrectionInstruction } from "@/lib/voice-guard";
import {
  isTierOverrun,
  parseDeclaredTier,
  responseTierDoctrine,
  stripTierToken,
  tierOverrunCorrection,
} from "@/lib/response-tier-guard";
import { propagateAttributes, startObservation } from "@langfuse/tracing";

/**
 * Defensive re-strip of every control token after a corrective rewrite
 * (2026-11-03, Mark's v4 finding: a raw [[UNSOLICITED_DEMO_OFFER]] token
 * leaked into 3 replies). A corrective generateText call shares the same
 * system prompt that produced the original reply, so it can re-emit any of
 * these markers — and nothing upstream of a given guard's own check strips a
 * SECOND occurrence introduced by a LATER guard's rewrite. Applying the full
 * set after every rewrite, not just the token that guard itself cares about,
 * closes that regardless of which guard ends up running last.
 */
function stripAllControlTokens(text: string): string {
  return stripScheduleToken(
    stripEvidenceLedgerTokens(stripTierToken(stripDemoOfferToken(text))),
  );
}

/**
 * Explicit Langfuse "retriever" observation for the plain embeddings-mode
 * path (2026-10-30, Mitch's retrieval-evidence ask for the Corgi hybrid
 * test). Mirrors hybrid.ts's emitRetrievalSpan — added here because the
 * generic AI SDK/Langfuse auto-instrumentation wasn't surfacing the
 * embedding step's input or the retrieved chunks on the generation span, so
 * this doesn't depend on that working. Includes full chunk content (unlike
 * hybrid.ts's ids-only debug capture) since there's no other reliable place
 * this now shows up. Never throws — observability must not break retrieval.
 */
function emitEmbeddingsRetrievalSpan(queryText: string, chunks: KbMatch[]): void {
  try {
    const span = startObservation("retrieval", {}, { asType: "retriever" });
    span.update({
      input: { query: queryText },
      output: {
        results: chunks.map((c) => ({
          id: c.id,
          similarity: c.similarity,
          sourceFilename: c.sourceFilename,
          content: c.content,
        })),
      },
    });
    span.end();
  } catch {
    // Observability is best-effort; a tracing-layer failure must never surface as a retrieval failure.
  }
}
import {
  checkOrigin,
  corsHeaders,
  extractApiKey,
  resolveClientFromApiKey,
} from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Chat endpoint. Server-authoritative (ADR-0001), grounded (ADR-0005), and
 * authenticated by publishable API key + domain whitelist (ADR-0002).
 *
 * Flow: Bearer key → client (401) → domain whitelist (403) → resolve/mint
 * conversation → retrieve grounded context → stream Sonnet 4.6 → persist.
 */
export async function POST(req: Request) {
  const reqOrigin = req.headers.get("origin");

  const jsonError = (status: number, message: string, origin: string | null) =>
    Response.json({ error: message }, { status, headers: corsHeaders(origin) });

  // 1. Authenticate the client by API key.
  const key = extractApiKey(req);
  if (!key) return jsonError(401, "Missing API key", reqOrigin);
  const clientId = await resolveClientFromApiKey(key);
  if (!clientId) return jsonError(401, "Invalid API key", reqOrigin);

  const data = dataForClient(clientId);
  const client = await data.getClient();
  if (!client) return jsonError(401, "Invalid API key", reqOrigin);

  // 2. Domain whitelist. A disallowed origin gets no CORS grant (origin=null),
  //    so the browser blocks the response — the intended rejection.
  const origin = checkOrigin(req, client.allowedOrigins);
  if (!origin.ok) return jsonError(403, "Origin not allowed", null);

  // 3. Parse the request.
  let body: {
    conversationId?: string;
    message?: string;
    thinkingEffort?: string;
    chipTapped?: boolean;
    opener?: string;
    pageChange?: unknown;
    page?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "Invalid JSON body", origin.origin);
  }
  // Page-change turn (EXA-56): `pageChange` replaces `message` — there is no
  // visitor utterance, the model writes a one-time acknowledgment. See
  // src/lib/page-change.ts and docs/integration/reunited-chat-api.md.
  let pageChange: PageChange | null = null;
  if (body.pageChange !== undefined) {
    if (body.message !== undefined || body.chipTapped !== undefined || body.opener !== undefined) {
      return jsonError(400, "pageChange cannot be combined with message, chipTapped or opener", origin.origin);
    }
    const parsed = parsePageChange(body.pageChange);
    if (!parsed.ok) return jsonError(400, parsed.error, origin.origin);
    pageChange = parsed.value;
  }
  // Log-only navigation (EXA-57): a page change with first:false after the
  // acknowledgment has been given. No model call, nothing stored; just a
  // Langfuse event so navigation-after-engagement can be analysed.
  if (pageChange && !pageChange.first) {
    const navConversationId = body.conversationId?.trim();
    if (!navConversationId) {
      return jsonError(400, "conversationId is required for a navigation event", origin.origin);
    }
    if (!(await data.conversationExists(navConversationId))) {
      return jsonError(404, "Unknown conversation", origin.origin);
    }
    try {
      propagateAttributes(
        {
          traceName: "navigation",
          sessionId: navConversationId,
          userId: clientId,
          tags: [`client:${client.name}`, "type:navigation"],
          metadata: { clientId, clientName: client.name, eventType: "navigation" },
        },
        () => {
          const event = startObservation(
            "navigation",
            { input: navigationEventInput(pageChange) },
            { asType: "event" },
          );
          event.end();
        },
      );
    } catch {
      // Observability is best-effort; a tracing failure must not fail the page.
    }
    return new Response(null, {
      status: 204,
      headers: {
        ...corsHeaders(origin.origin),
        "x-conversation-id": navConversationId,
        "x-turn-type": "navigation",
      },
    });
  }
  // Page awareness for normal turns; ignored on pageChange turns (unchanged).
  const parsedPage = pageChange ? null : parseCurrentPage(body.page);
  if (parsedPage && !parsedPage.ok) return jsonError(400, parsedPage.error, origin.origin);
  const currentPage = parsedPage?.ok ? parsedPage.value : null;
  const message = pageChange ? pageChangeRetrievalQuery(pageChange) : body.message?.trim();
  if (!message) return jsonError(400, "message is required", origin.origin);

  // Cross-client, no per-client gate (2026-10-31, Mitch's "bare chip" fix):
  // true when `message` is the verbatim label of a chip the visitor tapped,
  // rather than something they typed. Harmless and a no-op for any widget
  // that doesn't send it — see chipTapDoctrine (prompt.ts) for how the model
  // is told to use it, and docs/integration/corgi-chat-api.md for the
  // contract. Production Chat UIs live outside this repo; this only fixes
  // the backend's half (previously: zero signal, the model had to guess
  // "was this a tap" from wording alone, which is why bare-chip handling
  // failed outright in the 10-30 test).
  if (body.chipTapped !== undefined && typeof body.chipTapped !== "boolean") {
    return jsonError(400, "chipTapped must be a boolean", origin.origin);
  }
  const chipTapped = body.chipTapped === true;

  // Fixed widget messages (EXA-21, per-client config, no gate): `opener` names
  // the fixed bot message the visitor is replying to (page opener, limit
  // message, Contact opener). The widget shows that text without a model call,
  // so the server never saw it; the id lets us save the client's configured
  // text as a bot turn ahead of this message. Only an id is accepted, never
  // text, so a caller can only pick from widget_config.openers.
  if (body.opener !== undefined && (typeof body.opener !== "string" || !OPENER_ID_PATTERN.test(body.opener))) {
    return jsonError(400, "opener must be a valid opener id", origin.origin);
  }
  const openerId = body.opener;

  // Per-client opt-in (2026-10-30, Corgi's high-vs-xhigh thinking test): lets
  // the caller pick the Anthropic `effort` level per request. Ignored
  // entirely for any client without `allowThinkingEffortOverride` — see
  // parseAllowThinkingEffortOverride (data.ts).
  let thinkingEffort: "high" | "xhigh" | undefined;
  if (client.allowThinkingEffortOverride) {
    if (body.thinkingEffort === undefined) {
      thinkingEffort = "high";
    } else if (body.thinkingEffort === "high" || body.thinkingEffort === "xhigh") {
      thinkingEffort = body.thinkingEffort;
    } else {
      return jsonError(400, 'thinkingEffort must be "high" or "xhigh"', origin.origin);
    }
  }

  // Per-client static config (2026-10-30, Mitch's demo-offer cap; made
  // Corgi's permanent setting 2026-11-02 once Mitch decided to enable it —
  // the per-request override this briefly had, for isolating the thinking-
  // effort test from the cap, was retired along with that decision). See
  // parseDemoOfferLimit (data.ts).
  const demoOfferLimitEffective = client.demoOfferLimit;

  // 4. Resolve or mint the conversation (unguessable id — ADR-0001).
  let conversationId: string;
  const provided = body.conversationId?.trim();
  if (provided) {
    if (!(await data.conversationExists(provided))) {
      return jsonError(404, "Unknown conversation", origin.origin);
    }
    conversationId = provided;
  } else {
    conversationId = await data.createConversation();
  }

  // 5. History (server-owned) + grounded context for the new message.
  const history = await data.listMessages(conversationId);

  // Resolve the fixed opener this message answers. An unknown id (widget and
  // config out of step) is ignored rather than failing the visitor's chat, and
  // flagged on the response so the mismatch is visible. If the last stored turn
  // is already this exact text (a retry), it is not saved twice.
  let openerText: string | null = null;
  let openerIgnored = false;
  if (openerId) {
    const known = (await data.getWidgetConfig()).openers[openerId];
    if (!known) {
      openerIgnored = true;
    } else {
      const last = history[history.length - 1];
      if (!(last && last.role === "assistant" && last.content === known)) openerText = known;
    }
  }

  // Per-client opt-in (2026-10-30, Mitch's demo-offer limit) — see
  // src/lib/demo-offer-guard.ts and parseDemoOfferLimit (data.ts). Used to
  // tell the model, this turn, whether its one allowed unsolicited offer is
  // already used.
  const demoOfferCount = demoOfferLimitEffective
    ? await data.getUnsolicitedDemoOfferCount(conversationId)
    : 0;

  // Per-client opt-in (2026-10-31, Mitch's evidence-continuity fix for
  // Hybrid's false retractions) — see src/lib/evidence-ledger.ts. Only ever
  // true on the plain-embeddings path (Full KB never loses a fact from
  // context; Comm-Fit's hybrid_rerank path is untouched, out of scope here).
  // Disabled for Corgi (2026-10-31, Mitch: Corgi stays on Full KB, no
  // further Hybrid work there) — the implementation stays as built, in case
  // it's needed for a future large-KB Hybrid client (Comm-Fit, maybe), but
  // nothing reaches it while evidenceLedgerEnabled is off. The per-request
  // block-visibility override this briefly had (Mark's isolation test) was
  // removed with it — that test is no longer happening.
  const evidenceLedgerActive = config.retrieval.mode === "embeddings" && client.evidenceLedgerEnabled;
  const establishedFacts = evidenceLedgerActive ? await data.getEstablishedFacts(conversationId) : [];

  let context: string;
  let hybridResult: HybridResult | null = null;
  // This turn's actually-retrieved embeddings chunks, kept in scope past the
  // branch below so the evidence ledger can resolve a marked RF id against
  // what was really retrieved — never trusting the model's marker alone.
  let embeddingsChunks: KbMatch[] = [];
  if (client.retrieval.mode === "hybrid_rerank") {
    // Per-client opt-in (2026-09, Comm-Fit only) — dense+sparse candidates,
    // model rerank, RRF fallback. See src/lib/retrieval/hybrid.ts.
    hybridResult = await retrieveHybrid(data, message, client.retrieval, client.model);
    context = formatChunks(hybridResult.chunks);
  } else if (client.fullKbMode) {
    // Per-client opt-in (2026-10-29, Corgi's "full-KB test") — see
    // parseFullKbMode. Bypasses the embeddings floor entirely.
    context = client.knowledgeBase;
  } else if (config.retrieval.mode === "embeddings") {
    const queryEmbedding = await embedQuery(message);
    embeddingsChunks = await data.matchKbChunks(
      queryEmbedding,
      config.retrieval.topK,
      // Per-client floor override (data.ts) — see parseEmbeddingsSimilarityThreshold.
      client.embeddingsSimilarityThreshold ?? config.retrieval.similarityThreshold,
    );
    emitEmbeddingsRetrievalSpan(message, embeddingsChunks);
    context = formatChunks(embeddingsChunks);
  } else {
    // Interim full-KB mode (ADR-0008): the whole KB text, no embeddings.
    context = client.knowledgeBase;
  }

  // Prompt caching (2026-10-26, Reunited A/B/C/D test): the stable part (every-
  // thing but the retrieved KB context — see buildSystemPromptParts) is
  // identical across every request for a given client/config, so it's the one
  // marked cacheable; the volatile KB context sits after the cache breakpoint,
  // uncached, since for embeddings/hybrid retrieval it's a different set of
  // chunks every turn. Two SystemModelMessages, not one string, because AI
  // SDK only exposes per-block provider options this way.
  //
  // fullKbMode is the exception (2026-10-30, found while costing Corgi's
  // full-KB arm): `volatile` there is the entire KB text, byte-identical
  // every turn until the KB itself changes — not "turn to turn" at all — so
  // it gets its own cache breakpoint too. Leaving it uncached wasn't a
  // deliberate choice for that mode; the slot was built for the genuinely
  // per-turn-varying retrieval case and fullKbMode just reused it.
  //
  // `stable` is no longer strictly request-invariant either, as of the
  // demo-offer marker splice below — it now has (at most) two cached
  // variants per client, same idea as fullKbMode's two volatile variants.
  // The marker contract (demo-offer-guard.ts) is spliced in only when this
  // turn's effective flag is on — Mitch, 2026-10-30: the model must see no
  // trace of the mechanism at all when it's off, not just have it unenforced.
  // `client.guidelines` itself stays the permanent "off" baseline.
  const guidelinesForPrompt = demoOfferLimitEffective
    ? withDemoOfferMarkerContract(client.guidelines)
    : client.guidelines;

  const { stable, volatile } = buildSystemPromptParts({
    clientName: client.name,
    guidelines: guidelinesForPrompt,
    qaSamples: client.qaSamples,
    context,
    scheduler: client.scheduler,
    howToAnswerOverride: client.howToAnswerOverride,
    exactlyBookingStyle: client.exactlyBookingStyle,
    examplesHeading: client.examplesHeading,
    exactlyMeetingNote: client.exactlyMeetingNote,
    exactlyIsClient: client.exactlyIsClient,
  });
  // Evidence-ledger marker contract (2026-10-31) — static per client/config,
  // same reasoning as fullKbMode/evidenceLedgerEnabled being constant for a
  // given client, so it stays part of the cached `stable` block rather than
  // volatile. Absent entirely for a client without the flag.
  const stableWithEvidenceLedger = evidenceLedgerActive
    ? `${stable}\n\n${establishedFactMarkerContract()}`
    : stable;
  // Response-tier marker contract (2026-11-02) — static per client/config,
  // same reasoning as the evidence-ledger splice above. Absent entirely for
  // a client without the flag.
  const stableWithTierDoctrine = client.responseTierGuardEnabled
    ? `${stableWithEvidenceLedger}\n\n${responseTierDoctrine()}`
    : stableWithEvidenceLedger;
  // The cap-reached instruction varies by conversation state, but it's still
  // byte-identical across every subsequent turn once that state is reached
  // (demoOfferCount only ever goes 0 → 1, never back), so it doesn't disqualify
  // fullKbMode's cache breakpoint below — it just means two possible cached
  // variants (cap-reached / not) instead of one, each still reused turn to
  // turn within its own state.
  const volatileWithDemoOfferState =
    demoOfferLimitEffective && demoOfferCount > 0
      ? `${volatile}\n\n${
          demoOfferStyle(client.guidelines) === "meeting"
            ? meetingOfferCapReachedInstruction()
            : demoOfferCapReachedInstruction()
        }`
      : volatile;
  // Evidence-ledger block (2026-10-31) — genuinely volatile: it grows as the
  // model marks more facts over the conversation, so it belongs after the
  // cache breakpoint same as the retrieved context itself.
  const volatileWithEvidenceLedger = evidenceLedgerActive
    ? `${volatileWithDemoOfferState}\n${establishedFactsBlock(establishedFacts)}`
    : volatileWithDemoOfferState;
  const cacheControl = { anthropic: { cacheControl: { type: "ephemeral" as const } } };
  const system: SystemModelMessage[] = [
    { role: "system", content: stableWithTierDoctrine, providerOptions: cacheControl },
    {
      role: "system",
      content: volatileWithEvidenceLedger,
      ...(client.fullKbMode ? { providerOptions: cacheControl } : {}),
    },
    // Per-turn page note, after every cache breakpoint so it never perturbs caching.
    ...(currentPage ? [{ role: "system" as const, content: currentPageNote(currentPage) }] : []),
  ];

  // The chip-tap prefix is model-facing only — history and retrieval
  // (embedQuery/matchKbChunks above, appendMessage below) all use the raw
  // `message`, never this. See chipTapDoctrine (prompt.ts).
  const modelFacingMessage = pageChange
    ? pageChangeTurn(pageChange)
    : chipTapped
      ? `${CHIP_TAP_PREFIX}${message}`
      : message;
  const messages: ModelMessage[] = [
    ...history.map((m): ModelMessage => ({ role: m.role, content: m.content })),
    ...(openerText ? [{ role: "assistant", content: openerText } as ModelMessage] : []),
    { role: "user", content: modelFacingMessage },
  ];

  // 6. Persist the opener (if any) and the user message before generating — the
  //    server owns the record, and the opener must precede the reply to it.
  if (openerText) await data.appendMessage(conversationId, "assistant", openerText);
  // A page-change turn has no visitor message: only the acknowledgment (the
  // assistant turn, saved below) enters history.
  if (!pageChange) await data.appendMessage(conversationId, "user", message);

  // Mechanical output guard (label + banned-phrase backstop) for clients whose
  // Guidelines require it — see src/lib/illustrative-guard.ts. Reunited only,
  // today. Guarded clients give up true token streaming for the reply (the
  // guard needs the full text before anything is sent) in exchange for the
  // guard actually holding; ungated clients are unaffected either way.
  const guard = getOutputGuard(client.name);
  // The demo-offer cap needs the same tradeoff for the same reason — it has
  // to see the whole reply (and possibly correct it) before anything is sent.
  // Keyed on this turn's effective flag, not mere availability: the marker
  // contract only reaches the model (via withDemoOfferMarkerContract above)
  // when effective is on, so an "off" turn has nothing to catch — it gets
  // real streaming back, same latency as a client with the feature absent
  // entirely, which is the point of turning it off for comparability.
  // The evidence ledger needs the same tradeoff for the same reason — the
  // marker tokens have to be caught and stripped before anything is sent.
  const needsFullText =
    Boolean(guard) ||
    demoOfferLimitEffective ||
    evidenceLedgerActive ||
    client.voiceGuardEnabled ||
    client.responseTierGuardEnabled;

  // Langfuse tracing (ADR-0006). `propagateAttributes` stamps trace-level
  // attributes onto the spans the @langfuse/vercel-ai-sdk integration creates.
  // Wrapping the streamText call is enough: the AI SDK opens its root span
  // synchronously here, so it inherits these before streaming continues.
  const tracingAttributes = {
    // A page-change turn is its own event type, never a visitor question.
    traceName: pageChange ? "page-change" : "chat",
    // One conversation = one Langfuse session, so every turn aggregates
    // together for per-session analysis (the ask).
    sessionId: conversationId,
    // Our tenant (client) is the billable/analytical unit — end-user sessions
    // are anonymous. Using userId for the client unlocks Langfuse's per-user
    // cost/usage/session dashboards per client. (If per-end-user identity is
    // added later, userId shifts to the end user; client stays in metadata/tags.)
    userId: clientId,
    tags: [`client:${client.name}`, ...(pageChange ? ["type:page-change"] : [])],
    metadata: {
      clientId,
      clientName: client.name,
      ...(pageChange ? { eventType: "page_change", pageFrom: pageChange.from ?? "", pageTo: pageChange.to } : {}),
    },
  };

  // Call-level, not per-message — independent of the cacheControl set on the
  // stable system message above. `thinking` is left unset: claude-sonnet-5-5
  // is adaptive-only, so `effort` alone controls how much it thinks.
  const thinkingProviderOptions = thinkingEffort
    ? { anthropic: { effort: thinkingEffort } }
    : undefined;

  const result = propagateAttributes(tracingAttributes, () =>
    streamText({
      model: resolveChatModel(client.model),
      system,
      messages,
      ...(thinkingProviderOptions ? { providerOptions: thinkingProviderOptions } : {}),
      telemetry: {
        isEnabled: true,
        functionId: pageChange ? "page-change" : "chat",
      },
      // Clients needing full-text handling persist after that runs (below),
      // not here — `text` at this point hasn't been checked yet.
      ...(needsFullText
        ? {}
        : {
            onFinish: async ({ text }) => {
              // Strip the booking cue before persisting: history and analytics
              // carry the words the visitor saw, not the control token (which is
              // stripped client-side too). The token is a transient render
              // signal, not content.
              await data.appendMessage(
                conversationId,
                "assistant",
                stripScheduleToken(text),
              );
            },
          }),
    }),
  );

  // Retrieval introspection for the smoke/eval capture, opt-in via a shared
  // token so ordinary widget traffic never carries it. Ids/scores/ranks only
  // — never chunk content, which the capture already has from the context.
  const debugToken = req.headers.get("x-debug-retrieval");
  const responseHeaders: Record<string, string> = {
    ...corsHeaders(origin.origin),
    "x-conversation-id": conversationId,
  };
  if (thinkingEffort) {
    responseHeaders["x-thinking-effort"] = thinkingEffort;
  }
  if (pageChange) {
    responseHeaders["x-turn-type"] = "page-change";
  }
  if (openerIgnored) {
    responseHeaders["x-opener-ignored"] = "true";
  }
  if (hybridResult && env.debugRetrievalToken && debugToken === env.debugRetrievalToken) {
    responseHeaders["x-retrieval-debug"] = JSON.stringify({
      method: hybridResult.method,
      reason: hybridResult.reason,
      results: hybridResult.debug,
    });
  }

  if (!needsFullText) {
    return result.toTextStreamResponse({ headers: responseHeaders });
  }

  let finalText = await result.text;

  if (guard) {
    // [P2-N1]: a reply using banned builder language is regenerated once, then
    // minimally rewritten if it still hits. Rare in practice (adversarial or
    // meta turns only), so this extra model call never touches the common path.
    const bannedHits = findBannedPhrases(guard, finalText);
    if (bannedHits.length > 0) {
      const { text: rewritten } = await generateText({
        model: resolveChatModel(client.model),
        system,
        messages: [
          ...messages,
          { role: "assistant", content: finalText },
          {
            role: "user",
            content: `That reply used internal terms that must never reach a visitor: ${bannedHits.join(", ")}. Rewrite your last reply so it says the same thing without those terms and without naming the mechanism — keep the content, tone, and the illustrative label (if present) exactly as they were.`,
          },
        ],
        ...(thinkingProviderOptions ? { providerOptions: thinkingProviderOptions } : {}),
        telemetry: { isEnabled: true, functionId: "chat-banned-phrase-rewrite" },
      });
      finalText =
        findBannedPhrases(guard, rewritten).length > 0
          ? guard.minimalRewrite(rewritten)
          : rewritten;
    }

    // [P2-L2]: a reply that repeats, recalculates, or summarizes an illustrative
    // figure without the label gets the label appended mechanically.
    finalText = applyLabelGuard(guard, finalText);
  }

  // Demo-offer cap (2026-10-30) — see src/lib/demo-offer-guard.ts. The model
  // self-reports an unsolicited offer via the token; the server decides what
  // it means given the count read at the top of this request. The model only
  // ever sees the marker contract when demoOfferLimitEffective was on for
  // this turn (withDemoOfferMarkerContract above), so checking for the token
  // is keyed on the same flag — an "off" turn can't produce one to catch.
  let demoOfferCountAfter = demoOfferCount;
  if (demoOfferLimitEffective && hasDemoOfferToken(finalText)) {
    if (demoOfferCount > 0) {
      // Violation: the cap was already used. One corrective retry, mirroring
      // the illustrative guard's single-retry shape — rare in practice, since
      // the dynamic instruction above already told the model not to.
      const { text: rewritten } = await generateText({
        model: resolveChatModel(client.model),
        system,
        messages: [
          ...messages,
          { role: "assistant", content: finalText },
          {
            role: "user",
            content:
              demoOfferStyle(client.guidelines) === "meeting"
                ? meetingOfferViolationCorrection()
                : demoOfferViolationCorrection(),
          },
        ],
        ...(thinkingProviderOptions ? { providerOptions: thinkingProviderOptions } : {}),
        telemetry: { isEnabled: true, functionId: "chat-demo-offer-correction" },
      });
      // Last resort if the retry still offers: strip just the token. The
      // human-readable offer sentence can survive this rare double-violation
      // path — there's no generic, safe way to excise a whole sentence
      // mechanically the way the illustrative guard's word-level regex can.
      finalText = stripAllControlTokens(rewritten);
    } else {
      // First unsolicited offer this conversation — allowed. Record it so
      // every later turn sees the cap as already used.
      await data.incrementUnsolicitedDemoOfferCount(conversationId);
      demoOfferCountAfter = 1;
    }
    // Never let the raw token reach a visitor, enforcement on or off.
    finalText = stripDemoOfferToken(finalText);
  }
  if (demoOfferLimitEffective) {
    responseHeaders["x-demo-offer-count"] = String(demoOfferCountAfter);
    responseHeaders["x-demo-offer-limit-active"] = String(demoOfferLimitEffective);
  }

  // Evidence ledger (2026-10-31) — see src/lib/evidence-ledger.ts. Resolve
  // whatever the model marked as established against what was ACTUALLY
  // retrieved this turn (never trusting the marker alone) and persist any
  // new facts. [[SUPERSEDED:RF-nnn]] is deliberately log-only (Mitch,
  // 2026-10-31): a correction never removes a passage from the ledger —
  // the passage is still valid evidence, only the model's earlier statement
  // about it was wrong — so it's just surfaced on a response header for
  // grading, not applied here. Strip both token kinds before anything is
  // sent or saved, same discipline as the other control tokens above.
  if (evidenceLedgerActive) {
    const newFacts = resolveEstablishedFacts(parseEstablishedFactIds(finalText), embeddingsChunks);
    const correctedIds = parseSupersededFactIds(finalText);
    const ledgerAfter = mergeEstablishedFacts(establishedFacts, newFacts);
    if (ledgerAfter !== establishedFacts) {
      await data.setEstablishedFacts(conversationId, ledgerAfter);
    }
    finalText = stripEvidenceLedgerTokens(finalText);
    responseHeaders["x-established-facts-count"] = String(ledgerAfter.length);
    if (correctedIds.length > 0) {
      responseHeaders["x-corrected-facts"] = correctedIds.join(",");
    }
  }

  // Response-tier check (2026-11-02) — see src/lib/response-tier-guard.ts.
  // The model declares its own tier for the question; this only catches a
  // gross over-run of that SELF-declared tier, never an under-run (never
  // penalize being concise).
  //
  // 2026-11-03, Mitch's v4 ruling: Mark's round found the overrun rate was
  // 45.6%, not the "rare in practice" this was designed around — and in 5 of
  // 11 sampled corrections, the rewrite dropped a qualification, limitation,
  // or disclosure (one real loss: the guaranty-fund line in S1 r2). Detection
  // and declaration stay on (responseTierGuardEnabled) so the diagnostics
  // keep flowing for production architecture work, but the corrective
  // rewrite itself is now a separate, independently-gated action
  // (responseTierCorrectionEnabled) — off for every client, including Corgi,
  // until the correction prompt is proven not to drop disclosures.
  if (client.responseTierGuardEnabled) {
    const declaredTier = parseDeclaredTier(finalText);
    const textWithoutToken = stripTierToken(finalText);
    const overrun = declaredTier !== null && isTierOverrun(declaredTier, textWithoutToken);
    if (overrun) {
      responseHeaders["x-response-tier-overrun"] = "true";
    }
    if (overrun && client.responseTierCorrectionEnabled && declaredTier) {
      const { text: rewritten } = await generateText({
        model: resolveChatModel(client.model),
        system,
        messages: [
          ...messages,
          { role: "assistant", content: finalText },
          { role: "user", content: tierOverrunCorrection(declaredTier) },
        ],
        ...(thinkingProviderOptions ? { providerOptions: thinkingProviderOptions } : {}),
        telemetry: { isEnabled: true, functionId: "chat-tier-overrun-rewrite" },
      });
      finalText = stripAllControlTokens(rewritten);
      responseHeaders["x-response-tier-corrected"] = "true";
    }
    responseHeaders["x-response-tier"] = parseDeclaredTier(finalText) ?? "none";
    finalText = stripTierToken(finalText);
  }

  // Third-person voice check (2026-11-02) — see src/lib/voice-guard.ts.
  // Mechanical scan for the client's own brand name used as a narrator
  // ("Corgi says...", "Corgi's own pages..."); runs after the tier check so
  // it sees whatever text actually ships. One corrective retry, same shape
  // as the other guards above.
  if (client.voiceGuardEnabled && hasThirdPersonSelfReference(finalText, client.name)) {
    const { text: rewritten } = await generateText({
      model: resolveChatModel(client.model),
      system,
      messages: [
        ...messages,
        { role: "assistant", content: finalText },
        { role: "user", content: voiceCorrectionInstruction(client.name) },
      ],
      ...(thinkingProviderOptions ? { providerOptions: thinkingProviderOptions } : {}),
      telemetry: { isEnabled: true, functionId: "chat-voice-rewrite" },
    });
    finalText = stripAllControlTokens(rewritten);
    responseHeaders["x-voice-corrected"] = "true";
  }

  await data.appendMessage(conversationId, "assistant", stripScheduleToken(finalText));

  // Strip the scheduler cue from the wire response too, not just the persisted
  // copy. Guarded clients (Reunited, today) don't necessarily enable the real
  // scheduler, but the model has been observed emitting the token anyway by
  // analogy with the Exactly-meeting booking instructions in the shared
  // scaffold (`exactlyKnowledge` in prompt.ts) — a cross-contamination the
  // guidelines-level ban can't fully prevent on its own. The streamed
  // (fast-path) response still relies on the widget's own display-time strip,
  // since this full-text path is the only one with the whole reply in hand
  // before sending.
  return new Response(stripScheduleTokenForDisplay(finalText), {
    headers: { ...responseHeaders, "Content-Type": "text/plain; charset=utf-8" },
  });
}

/** CORS preflight. Reflect the requested origin; real enforcement is on POST. */
export function OPTIONS(req: Request) {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(req.headers.get("origin")),
  });
}
