# Hybrid + rerank retrieval — implementation plan

**Date:** 2026-09-11
**Status:** design for review. Nothing built yet. Two decisions needed before I start (§7).
**Scope:** the approved repair — dense + sparse candidate generation, hosted rerank, RRF fallback, retirement of the hard 0.5 cosine floor, retrieval introspection — plus the Category A guidelines edit, in one build, on the frozen v1.0 / v1.4 / 424 corpus. No corpus change, no re-ingest.

---

## 1. Schema changes

Additive only — nothing removed, so tenants not moved to hybrid mode are unaffected.

```sql
-- Full-text search support for kb_chunks.
alter table kb_chunks add column if not exists content_tsv tsvector
  generated always as (to_tsvector('english', content)) stored;
create index if not exists kb_chunks_content_tsv_idx on kb_chunks using gin(content_tsv);

-- Dense candidates, no hard floor (low sanity gate only). Replaces the inside-the-function
-- 0.5 threshold that made a candidate pool impossible to build.
create or replace function match_kb_chunks_dense_candidates(
  p_client_id uuid, p_query_embedding vector(1536), p_candidate_count int
) returns table(id uuid, content text, source_filename text, source_page int,
                 dense_score float, dense_rank int)
language sql stable as $$
  select kb.id, kb.content, kb.source_filename, kb.source_page,
         1 - (kb.embedding <=> p_query_embedding) as dense_score,
         row_number() over (order by kb.embedding <=> p_query_embedding)::int as dense_rank
  from kb_chunks kb
  where kb.client_id = p_client_id
    and 1 - (kb.embedding <=> p_query_embedding) >= 0.15  -- sanity gate, not a precision floor
  order by kb.embedding <=> p_query_embedding
  limit p_candidate_count;
$$;

-- Sparse candidates via Postgres FTS.
create or replace function match_kb_chunks_sparse_candidates(
  p_client_id uuid, p_query_text text, p_candidate_count int
) returns table(id uuid, content text, source_filename text, source_page int,
                 sparse_score float, sparse_rank int)
language sql stable as $$
  select kb.id, kb.content, kb.source_filename, kb.source_page,
         ts_rank(kb.content_tsv, websearch_to_tsquery('english', p_query_text)) as sparse_score,
         row_number() over (
           order by ts_rank(kb.content_tsv, websearch_to_tsquery('english', p_query_text)) desc
         )::int as sparse_rank
  from kb_chunks kb
  where kb.client_id = p_client_id
    and kb.content_tsv @@ websearch_to_tsquery('english', p_query_text)
  order by sparse_score desc
  limit p_candidate_count;
$$;
```

`match_kb_chunks` (the original, threshold-inside function) is untouched, so HFA/SAS on the legacy path keep behaving exactly as today until they're deliberately migrated.

## 2. Per-client retrieval mode — scoped rollout, not a global flip

`config/index.ts`'s `retrieval` block is currently a global constant. This build adds a per-client override, mirroring the existing `widget_config.scheduler` pattern rather than changing behavior for every tenant at once:

```jsonc
// clients.widget_config.retrieval (new, optional)
{
  "mode": "hybrid_rerank",       // | "dense_legacy" (default if absent — today's behavior)
  "candidatePoolSize": 40,
  "finalTopK": 8,
  "rerankCutoff": 0.35,          // placeholder — from calibration
  "timeoutMs": 600,               // placeholder — from calibration
  "breaker": { "failureThreshold": 3, "windowMs": 30000, "cooldownMs": 60000 }
}
```

Comm-Fit ships with `mode: "hybrid_rerank"`; HFA and SAS are left unset (`dense_legacy`, today's exact behavior) until deliberately migrated after this is validated on Comm-Fit. See §7 — this is one of the two things I want confirmed before building, since it's a cross-tenant architecture decision, not just a Comm-Fit one.

## 3. Orchestration (`src/lib/retrieval/hybrid.ts`, new module)

```
async function retrieveHybrid(clientId, queryText, queryEmbedding, cfg):
  [dense, sparse] = await Promise.all([
    matchDenseCandidates(clientId, queryEmbedding, cfg.candidatePoolSize),
    matchSparseCandidates(clientId, queryText, cfg.candidatePoolSize),
  ])
  candidates = unionDedupe(dense, sparse)   // by chunk id; carries whichever rank/score each ranker gave it

  if breaker.isOpen():
    ordered = rrf(candidates); method = "rrf"; reason = "breaker_open"
  else:
    try:
      reranked = await withTimeout(rerank(queryText, candidates), cfg.timeoutMs)
      ordered  = reranked.filter(c => c.rerankScore >= cfg.rerankCutoff)
      method = "rerank"
      breaker.recordSuccess()
    catch (err):
      ordered = rrf(candidates)
      method = "rrf"; reason = classify(err)   // timeout | http_error | ratelimit | malformed
      breaker.recordFailure()
      log("rerank_degraded", { clientId, reason })

  result = ordered.slice(0, cfg.finalTopK)
  emitRetrievalSpan({ clientId, candidates, method, reason, final: result })
  return { chunks: result, method, reason }
```

**RRF** — no third-party call, <5ms, deterministic: `score(c) = Σ over rankers r that ranked c: 1 / (60 + rank_r(c))`. A chunk present in both dense and sparse gets both terms; a chunk in only one gets one term. This is what makes the fallback strictly better than today's dense-only + hard-floor path — the sparse signal is never dropped.

**Circuit breaker** — N failures in a rolling window trips it; while open, skip the rerank call entirely (straight to RRF) for a cooldown, so a sustained provider outage doesn't add the full timeout to every request. Breaker transitions logged.

## 4. Retrieval introspection

**(a) Langfuse `retrieval` span — always on.** New span per turn, child of the trace, recording: candidate pool (id, dense_rank/score, sparse_rank/score), method actually used (`rerank` | `rrf`), degradation reason if any, and the final chunk ids + scores that reached context. This is the same data the eval-platform design (`docs/eval-delivery-platform-design.md` §10) calls "retrieval introspection" — built once, used by both the smoke capture and, later, the automated harness.

**(b) Debug readout for the capture runner.** Request header `x-debug-retrieval: <DEBUG_TOKEN>` (new server-only env var) → response carries an `x-retrieval-debug` header with compact JSON: `[{id, source, dense_rank, dense_score, sparse_rank, sparse_score, rerank_score, final_rank}]`, plus `method` and `reason`. Kept to ids/scores/ranks only (no chunk content — the capture already has that from context) to stay well inside header size limits. Absent unless the token is present, so ordinary widget traffic never carries it. This is the field Mark asked for, shipping with the build rather than after it, and it's what gives Phase B's bundled change (hybrid+rerank + Category A cleanup) failure isolation per probe.

## 5. Chat route changes

`src/app/api/chat/route.ts`'s retrieval branch becomes:

```
if (client.retrievalConfig?.mode === "hybrid_rerank") {
  const { chunks, method, reason } = await retrieveHybrid(clientId, message, queryEmbedding, client.retrievalConfig);
  context = formatChunks(chunks);
} else if (config.retrieval.mode === "embeddings") {
  // unchanged legacy path
} else {
  // unchanged full-kb path
}
```

## 6. Category A guidelines edit

Applied as one commit to `client-config/comm-fit/guidelines.md`, per the approved plan (`kb/comm-fit/test_1/comm-fit-category-a-cleanup-plan-2026-09-10.md`, including the 2026-09-11 addendum), pushed via `set-config` alongside the code deploy — same sequencing as the earlier scheduler/contract-number reconcile.

## 7. The two decisions — resolved 2026-09-11

**(a) Reranker provider — no new vendor.** Matt asked whether hybrid + rerank could ship on the keys already provisioned, without a new signup. It can: the reranker is a **model call to Claude Haiku 4.5** (`claude-haiku-4-5-20251001`, pinned; live-verified against the real API before shipping) via the already-provisioned `ANTHROPIC_API_KEY`, using `generateObject` with a JSON-schema response (`{scores: [{id, relevance}]}`) instead of a hosted cross-encoder REST call. This is a provider substitution *within* the approved architecture (Mitch's "Option 4" specified hybrid candidate generation + a calibrated relevance cutoff replacing the hard floor + RRF fallback — it didn't prescribe a vendor), not a re-opened decision. Two deliberate cost/latency mitigations: candidates are scored on **260-char previews**, not full content, and the reranker's system prompt explicitly instructs it to score conflict/absence representation as high relevance (not just "does this state an answer") — directly serving the S1/S3 pass conditions, which a generic cross-encoder wouldn't know to do without the same instruction.

**(b) Scope — Comm-Fit only, confirmed.** Implemented as §2's per-client `widget_config.retrieval.mode` flag. `match_kb_chunks` (0001) is untouched; HFA and SAS default to `dense_legacy` and are unaffected.

## 8. Built — 2026-09-11

All code written and typechecked (`npm run typecheck` clean). Not yet deployed, not yet exercised end-to-end — see the one blocker below.

- `supabase/migrations/0005_hybrid_retrieval.sql` — additive: `content_tsv` generated column + GIN index on `kb_chunks`, plus `match_kb_chunks_dense_candidates` and `match_kb_chunks_sparse_candidates` (both low-floor candidate generators, no precision floor).
- `src/lib/data.ts` — `RetrievalConfig` type + `parseRetrievalConfig` (mirrors the existing `scheduler` pattern), `ClientConfig.retrieval`, and `matchDenseCandidates`/`matchSparseCandidates` on `ClientData` (new `kb_chunks` queries live in the data-access seam, per the file's own ADR-0004 rule — not in a separate module).
- `src/lib/retrieval/hybrid.ts` (new) — `retrieveHybrid`: dense+sparse candidate fetch → union/dedupe → Haiku rerank with timeout → RRF fallback on failure (classified `timeout`/`http_error`/`ratelimit`/`malformed`/`breaker_open`) → cutoff → top-k. Per-instance circuit breaker (documented limitation: not shared across concurrent Vercel/Fluid Compute instances — acceptable at Comm-Fit's current traffic, flagged for revisit before this scales). Best-effort Langfuse `retriever`-type observation (`startObservation(..., { asType: "retriever" })`) — wrapped so a tracing failure can never surface as a retrieval failure.
- `src/app/api/chat/route.ts` — branches to `retrieveHybrid` when `client.retrieval.mode === "hybrid_rerank"`; adds the `x-debug-retrieval` request-header-gated `x-retrieval-debug` response header (ids/ranks/scores/method/reason — no chunk content).
- `src/lib/auth.ts` — exposes the new header pair through CORS (`Access-Control-Allow-Headers`/`Expose-Headers`).
- `src/config/index.ts` — `env.debugRetrievalToken` (optional; absent = header never appears).

**Not yet done, deliberately:** the Category A `guidelines.md` edit has **not** been pushed to the live Comm-Fit client. Pushing it now, before hybrid retrieval is deployed, would leave the live bot running the reduced guidelines against the *old* dense-only/hard-floor retrieval — exactly the retrieval that was shown unable to reliably surface the facts the guidelines used to carry inline (phone/email at 0.36, no capabilities block, etc.). The two changes are coupled and must land together, as originally planned.

## 9. The one remaining blocker: applying the migration

`supabase-js` (everything this session's DB work has used) only calls already-defined tables/RPCs — it cannot run `ALTER TABLE` or `CREATE FUNCTION`. There is no Supabase CLI linked in this environment and no Postgres connection string in `.env`. Migrations 0001–0004 all carry the same instruction ("Apply in the Supabase SQL editor. Run 'with RLS'.") and show no CLI/`db push` trace in git — so this has always been a by-hand step, not something automated in this repo.

**I need one of two things from you:**
- Paste `supabase/migrations/0005_hybrid_retrieval.sql` into the Supabase dashboard SQL editor yourself (matches how 0001–0004 were applied; no new secret handling) — fastest.
- Or give me a direct Postgres connection string and I'll apply it myself (would need to add a `pg` client dependency, not currently installed).

Once the migration is applied, the sequence resumes exactly as planned: push the Category A guidelines edit, run calibration and record the six fields, deploy, confirm the frozen corpus is still what's live, self-check the six probes, hand off for Phase B capture.

## 8. Sequence (matches Mitch's approved plan)

1. Mark's two corpus enumerations — **done**, incorporated into the Category A plan addendum.
2. Category A edits to `guidelines.md` — ready, pending the go-ahead (no separate blocker).
3. Implement hybrid + rerank + RRF fallback + retrieval introspection — this document; starts once §7 is answered.
4. Execute calibration (`kb/comm-fit/test_1/comm-fit-reranker-calibration-plan-2026-09-11.md`), record the six fields.
5. Deploy; record the new build/deployment ID.
6. Confirm the same frozen corpus/hash/count (v1.0 / v1.4 / 424, `e0ffc53`) is still what's live.
7. Run Phase B cycle 1 — six probes (S1–S4, the off-topic control, S6 "what does Comm-Fit do") with full retrieval traces.
8. Clean → freeze. Failure → classify by branch (conflict-representation → bounded sibling expansion; S6 completeness → declared-group assembly, index block still on the table as a fallback) per the agreed plan. Two-cycle ceiling. No blind 14 until frozen.
