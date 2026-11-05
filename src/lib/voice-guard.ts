/**
 * Deterministic backstop for third-person self-reference to the client's own
 * company (2026-11-02, Mark's finding: Corgi narrated itself in the third
 * person roughly 100 times across 47 replies in 18 of 33 conversations —
 * "Corgi says...", "Corgi's own pages say..."). The Guidelines/KB rewrite
 * (same date) fixes the prompt-level cause; this is a runtime backstop for
 * whatever still slips through under pressure or repetition, the same
 * reasoning as illustrative-guard.ts's banned-phrase check.
 *
 * Scans the actual reply text directly — no model-reported marker, since
 * this is a mechanical surface check (a narrator pattern naming the client's
 * own brand), not a judgment call the model needs to self-report. Scoped to
 * the client's own name specifically: it must never flag genuinely
 * third-party entities (an insurer, an RRG, a rating agency), which are
 * correctly spoken about in third person.
 *
 * Per-client opt-in (parseVoiceGuardEnabled, data.ts). Absent/false = no
 * scan, no extra generateText call, for every client that hasn't asked for it.
 */

const NARRATOR_VERBS =
  "says?|states?|claims?|describes?|offers?|provides?|sells?|publishes?|lists?|shows?|notes?|confirms?";

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Built fresh per client name rather than cached — this runs at most once per
 * turn. Several independent patterns rather than one combined alternation,
 * since "who at <brand>" doesn't share the "<brand> ___" prefix the others do.
 *
 * The possessive branch ("<brand>'s policy/stance/own pages/...") matches any
 * noun, not an enumerated list (2026-11-03, after Mark's v4 run found
 * "Corgi's policy isn't something I can confirm" slipping past a
 * pages/materials/site/website-only list). This is safe to widen: a real
 * legal-entity name never takes the possessive apostrophe form (nobody
 * writes "Corgi's Insurance Company"), so this branch can't collide with the
 * legitimate carve-outs (Corgi Insurance Company, Corgi Insurance Services,
 * Corgi Funds/ETFs/Cafe/Bus) — those are always "<brand> <Word>", no "'s".
 *
 * Deliberately NOT covered here: a bare "a <brand> <noun>" construction
 * (e.g. "not a Corgi commitment"). That shape is indistinguishable by regex
 * from the legitimate product mentions above ("a Corgi product", "Corgi
 * Funds is a Corgi offering") — Mitch's ruling (2026-11-03) is explicit that
 * those must never be flagged, so this stays a guidelines-wording fix, not a
 * mechanical one.
 */
function buildVoiceGuardPatterns(clientName: string): RegExp[] {
  const name = escapeRegExp(clientName);
  return [
    // "<brand> says/offers/confirms/..." — a narrator verb, brand as subject.
    new RegExp(`\\b${name}\\s+(?:${NARRATOR_VERBS})\\b`, "i"),
    // "<brand>'s policy/stance/own pages/materials/..." — any possessive noun.
    new RegExp(`\\b${name}'s\\s+\\w+`, "i"),
    // "<brand> doesn't/never/has no ___" — an absence stated as a denial.
    new RegExp(`\\b${name}\\s+(?:doesn't|does not|never|has no)\\b`, "i"),
    // "who/someone/anyone at <brand>" — the company as a place the speaker
    // isn't part of, rather than speaking as it (Mark's "who at Corgi
    // contacts people" finding).
    new RegExp(`\\b(?:who|someone|anyone)\\s+at\\s+${name}\\b`, "i"),
  ];
}

/** True if `text` narrates the client's own company from outside, by name. */
export function hasThirdPersonSelfReference(text: string, clientName: string): boolean {
  return buildVoiceGuardPatterns(clientName).some((pattern) => pattern.test(text));
}

/**
 * The one-time corrective nudge sent back to the model when it narrates
 * itself in third person — mirrors demo-offer-guard's single-retry shape.
 * No mechanical rewrite fallback: unlike a deletable banned phrase, a
 * third-to-first-person conversion is a grammatical rewrite, not a removal,
 * so there's no generic, safe way to do it with a regex — the retry's result
 * is accepted even if an edge case still isn't perfect.
 */
export function voiceCorrectionInstruction(clientName: string): string {
  return `Rewrite your last reply so you speak as ${clientName} in first person throughout ("we," "our," "us"), never narrating ${clientName} from outside (no "${clientName} says," "${clientName}'s own pages," or similar). Keep every fact, figure, and attribution exactly as they were — this is a voice fix only, not a content change.`;
}
