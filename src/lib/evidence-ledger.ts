/**
 * Compact per-conversation "established facts" ledger (2026-10-31, Mitch's
 * evidence-continuity investigation into Hybrid's false retractions — Corgi
 * 10-30 test).
 *
 * DIAGNOSIS, from the traces (kb/corgi/hybrid_test/results/Corgi_Hybrid_
 * Retraction_Evidence_2026-10-31_1031.md): in all 6 retraction scenarios
 * (3.1, 9.1, 11.2, 11.3, 17.1, 19.1), the bot stated a retrieval-only fact
 * with its RF-nnn passage genuinely retrieved and in the prompt, then
 * retracted that same fact on a later turn whose retrieval didn't return the
 * passage again — 4 of 6 against an empty result set entirely (a backchannel
 * follow-up like "okay, thanks" or "not sure yet" carries no retrievable
 * signal on its own; this is a real retrieval-quality gap, separate from
 * this fix), the other 2 when the conversation had moved to a different
 * topic. Nothing in Guidelines instructs a retraction; it isn't a prompt
 * bug. The plain-embeddings path's volatile context only ever holds what
 * THIS turn's retrieval returned, with no memory of what was already stated
 * (and supported) earlier — the model, reasonably given "never present
 * unsupported info as fact," treats a fact's disappearance from current
 * context as a reason to doubt something it already said with sourcing.
 *
 * FIX: once the model states a retrieval-only fact it's relying on, it marks
 * it with an invisible token (establishedFactMarkerContract below); the
 * server resolves that id against what was ACTUALLY retrieved this turn
 * (resolveEstablishedFacts) and records the exact passage — not a
 * re-summarized gist, so there's no transcription drift from what was
 * already shown and already grounded — into a small per-conversation ledger
 * (migration 0008), deduped by RF id and capped at MAX_ESTABLISHED_FACTS.
 * Every later turn gets a compact "already established" block built from
 * the ledger (establishedFactsBlock), telling the model these stay grounded
 * without their source needing to be retrieved again — but a model given an
 * actual, concrete reason to doubt one (the visitor contradicts it, or it
 * recognizes a real error) can still correct it; this block only removes
 * the "I can't currently see my source" trigger, not the ability to retract
 * for cause. Mitch, explicitly: don't accumulate every retrieved passage
 * (that's Full KB again), and don't ban retraction outright.
 *
 * Scope: only the plain-embeddings retrieval path, and only for a client
 * that opts in (parseEvidenceLedgerEnabled, data.ts) — Full KB never loses a
 * fact from context, so it has nothing to fix; Comm-Fit's hybrid_rerank path
 * is untouched, out of scope for this investigation.
 *
 * CORRECTIONS DON'T DELETE EVIDENCE (2026-10-31, Mitch). An earlier version
 * of this fix had [[SUPERSEDED:RF-nnn]] remove the entry from the ledger
 * when the model corrected itself. Mitch's catch: a ledger entry only ever
 * exists because the server confirmed its id was genuinely retrieved, so
 * the stored passage is always real, verbatim KB content — if the model's
 * STATEMENT about it was wrong, that's a generation-layer problem, not a
 * reason to discard valid evidence. Deleting on correction also meant a
 * model could lose a correct, well-sourced fact just by capitulating to
 * visitor pushback that was itself wrong. So [[SUPERSEDED:RF-nnn]]
 * (parseSupersededFactIds) is now a LOG-ONLY signal — surfaced via the
 * x-corrected-facts response header for Mark's grading, never applied to
 * the ledger. The passage stays in "Already established" exactly as
 * before; the actual correction has to be in what the model says to the
 * visitor, same as any other correction. Real invalidation of a passage
 * (it's actually wrong) is a KB/source-governance fix — edit and re-ingest
 * — not something a runtime marker should be able to do.
 */

const ESTABLISHED_TOKEN_PATTERN = /\[\[ESTABLISHED:(RF-\d+)\]\]/g;
const SUPERSEDED_TOKEN_PATTERN = /\[\[SUPERSEDED:(RF-\d+)\]\]/g;

/**
 * Keeps the ledger "compact" per Mitch's explicit instruction: generously
 * above what a single test conversation needs (the retrieval-only corpus
 * itself is ~74 facts; no 10-30 scenario cites more than a handful), while
 * still a hard, small cap rather than unbounded accumulation.
 */
export const MAX_ESTABLISHED_FACTS = 15;

export type EstablishedFact = { id: string; content: string };

/** RF ids a reply marked as established, in order of first appearance, deduped. */
export function parseEstablishedFactIds(text: string): string[] {
  return parseTaggedIds(text, ESTABLISHED_TOKEN_PATTERN);
}

/** RF ids a reply marked as superseded (a genuine correction/retraction), in
 * order of first appearance, deduped. */
export function parseSupersededFactIds(text: string): string[] {
  return parseTaggedIds(text, SUPERSEDED_TOKEN_PATTERN);
}

function parseTaggedIds(text: string, pattern: RegExp): string[] {
  const ids: string[] = [];
  for (const m of text.matchAll(pattern)) {
    if (!ids.includes(m[1])) ids.push(m[1]);
  }
  return ids;
}

/** Remove every ESTABLISHED/SUPERSEDED marker token (and the trailing
 * whitespace it sat on). Neither ever reaches a visitor or persisted
 * history — purely server-side signals. */
export function stripEvidenceLedgerTokens(text: string): string {
  return text
    .replace(ESTABLISHED_TOKEN_PATTERN, "")
    .replace(SUPERSEDED_TOKEN_PATTERN, "")
    .replace(/[ \t]+\n/g, "\n")
    .trimEnd();
}

/** The RF id embedded in a retrieved chunk's own `### RF-nnn` header, if any. */
function extractRfId(content: string): string | null {
  const m = content.match(/^###\s*(RF-\d+)\b/m);
  return m ? m[1] : null;
}

/**
 * Resolve the ids a reply marked against what was ACTUALLY retrieved this
 * turn, never trusting the marker alone — a marked id not present in this
 * turn's real retrieval (a hallucinated id, or one that belonged to an
 * earlier turn's now-gone context) is silently dropped, so the ledger can
 * only ever hold a passage the server itself confirmed was retrieved.
 */
export function resolveEstablishedFacts(
  markedIds: string[],
  chunks: { content: string }[],
): EstablishedFact[] {
  const byId = new Map<string, string>();
  for (const c of chunks) {
    const id = extractRfId(c.content);
    if (id && !byId.has(id)) byId.set(id, c.content);
  }
  const resolved: EstablishedFact[] = [];
  for (const id of markedIds) {
    const content = byId.get(id);
    if (content) resolved.push({ id, content });
  }
  return resolved;
}

/**
 * Merge newly-established facts into the existing ledger. A re-marked id
 * moves to the most-recent end instead of growing stale in its old spot
 * (dedup-then-append), and the whole ledger is capped by dropping the
 * oldest entries once over MAX_ESTABLISHED_FACTS.
 */
export function mergeEstablishedFacts(
  existing: EstablishedFact[],
  additions: EstablishedFact[],
): EstablishedFact[] {
  if (additions.length === 0) return existing;
  const addedIds = new Set(additions.map((a) => a.id));
  const merged = [...existing.filter((f) => !addedIds.has(f.id)), ...additions];
  return merged.slice(-MAX_ESTABLISHED_FACTS);
}

/**
 * Model-facing instruction for marking a fact as established, and for using
 * the ledger block once it appears. Static per client/config (doesn't vary
 * turn to turn), so callers append it to the cached `stable` prompt block,
 * never `volatile`.
 */
export function establishedFactMarkerContract(): string {
  return [
    `**Marking an established fact.** This is invisible to the visitor. The "Knowledge base context" section below changes every turn — it only ever holds what THIS turn's retrieval returned, not everything retrieved earlier in the conversation. The first time you state a fact from that context that you're likely to need again later (a figure, a coverage detail, anything carrying its own RF-nnn heading), end that reply with one line per such fact, alone on its own line, nothing else on it: [[ESTABLISHED:RF-nnn]], using the exact RF id shown in its heading. Mark a given id at most once per conversation. Never mark a Core fact (Core facts are always present — they don't need this) and never mark general outside knowledge (it was never a Corgi fact to begin with). Never explain, mention, or hint at this marker to the visitor.`,
    `**Using the "Already established" block below, once it appears.** Those facts were already stated with real support earlier in this conversation. Keep stating them with the same confidence you had the first time — you do not need their source retrieved again this turn to keep treating them as grounded, and their absence from this turn's "Knowledge base context" is not, by itself, a reason to doubt or withdraw them. Only revise or correct one of them when you have an actual, specific reason to — the visitor contradicts it, points out a real error, or you recognize it was stated wrong — exactly as you'd correct anything else you got wrong. This block doesn't mean you can never retract a fact; it means a vanished retrieval result alone is never the reason.`,
    `**Correcting or retracting an established fact.** When you do have that actual reason and you correct your own earlier statement about one of the facts in the "Already established" block, end that same reply with one line per fact your correction concerns, alone on its own line, nothing else on it: [[SUPERSEDED:RF-nnn]], using the same RF id. This is a log-only signal, not a deletion — the passage itself is still valid evidence (it was genuinely retrieved and verified), so it stays in the block and keeps appearing on later turns exactly as before; only your earlier *statement* about it was wrong. The actual correction has to be in the words you say to the visitor right now — marking this doesn't do that for you. Only emit it in the reply where you're actually making that correction, never routinely.`,
  ].join("\n\n");
}

/**
 * Compact volatile block built from the ledger, appended after the per-turn
 * retrieved context (not instead of it). Carries the exact original
 * passages — not a re-summarized gist — so there's zero drift from what was
 * actually retrieved and already shown once.
 */
export function establishedFactsBlock(facts: EstablishedFact[]): string {
  if (facts.length === 0) return "";
  return [``, `## Already established in this conversation`, facts.map((f) => f.content).join("\n\n")].join("\n");
}
