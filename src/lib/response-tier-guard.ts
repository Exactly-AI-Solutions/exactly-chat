/**
 * Self-declared response-tier check (2026-11-02, Matt's architecture for
 * Mark's S14 finding: the bot kept explaining and volunteering pricing after
 * the visitor said they were just looking). Deliberately not a fixed length
 * limit — the Guidelines already refuse that ("word or question limits per
 * turn" is in the universal guidance's list of things left out on purpose),
 * because the right length is relative to the question, not an absolute.
 *
 * Instead, the model declares — as part of the same generation, no extra
 * model call — which of three tiers the question calls for, via an invisible
 * trailing marker. The server then checks the ACTUAL reply only against a
 * gross over-run of that SELF-declared tier: a self-consistency check (did
 * the model's own stated intent match what it produced), not a style
 * mandate. Under-running a tier is never flagged — penalizing a reply for
 * being more concise than its own declared tier would just incentivize
 * padding, the opposite of what this is for.
 *
 * Detection and the corrective rewrite are two SEPARATE opt-ins
 * (parseResponseTierGuardEnabled / parseResponseTierCorrectionEnabled,
 * data.ts). 2026-11-03, Mitch's v4 ruling on Corgi's round: overruns were
 * NOT rare (45.6% of replies), and in several sampled corrections the
 * rewrite dropped a qualification, limitation, or disclosure present in the
 * original — too risky to act on automatically for a regulated-insurance
 * mirror. Detection stays on where responseTierGuardEnabled is set, purely
 * for diagnostics (x-response-tier, x-response-tier-overrun headers); the
 * rewrite only fires where responseTierCorrectionEnabled is ALSO set, which
 * is nobody, until the correction prompt is proven not to drop disclosures.
 * Absent/false on either = no marker in the prompt / no rewrite / no extra
 * generateText call, for every client that hasn't asked for it.
 */

export type ResponseTier = "SHORT" | "MEDIUM" | "LONG";

const TIER_TOKEN_PATTERN = /\[\[TIER:(SHORT|MEDIUM|LONG)\]\]/;

// Generous sanity bounds, not style targets — see module doc. LONG has no
// ceiling (a genuinely complex decision earns the room it needs); no tier
// has a floor.
const WORD_CEILING: Record<ResponseTier, number | null> = {
  SHORT: 90,
  MEDIUM: 250,
  LONG: null,
};

/** The tier the model declared for this reply, or null if it didn't (or the flag is off). */
export function parseDeclaredTier(text: string): ResponseTier | null {
  const match = text.match(TIER_TOKEN_PATTERN);
  return (match?.[1] as ResponseTier | undefined) ?? null;
}

/** Remove the marker (and the trailing whitespace it sat on) before anything is sent or saved. */
export function stripTierToken(text: string): string {
  return text.replace(TIER_TOKEN_PATTERN, "").replace(/[ \t]+\n/g, "\n").trimEnd();
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** True if the reply (with the marker already stripped) runs well past what its own declared tier calls for. */
export function isTierOverrun(tier: ResponseTier, textWithoutToken: string): boolean {
  const ceiling = WORD_CEILING[tier];
  return ceiling !== null && wordCount(textWithoutToken) > ceiling;
}

/**
 * Spliced into the stable (cacheable) system block when the flag is on —
 * static per client/config, same reasoning as the other marker contracts.
 */
export function responseTierDoctrine(): string {
  return [
    `## Response-tier marker`,
    `Before you finish, judge which of three tiers this question calls for, by the "Be proportionate" principle above: SHORT (a simple or exploratory question — answer and stop), MEDIUM (a real question that deserves a full, focused answer), or LONG (a complex decision that genuinely warrants depth). End your reply with that tier, alone on the final line, as one of these exact markers and nothing else on the line: [[TIER:SHORT]], [[TIER:MEDIUM]], or [[TIER:LONG]]. This is a silent self-check, invisible to the visitor — never explain it, mention it, or hint at it in what the visitor sees. Pick the tier your answer actually calls for, never the one that would excuse its length.`,
  ].join("\n");
}

/**
 * The one-time corrective nudge sent back to the model when its reply
 * overran its own declared tier — mirrors demo-offer-guard's single-retry
 * shape. Asks for a rewrite, not a trim, so the model re-judges what the
 * question actually needs rather than mechanically truncating.
 */
export function tierOverrunCorrection(tier: ResponseTier): string {
  return `You marked that reply ${tier}, but it ran well past what a ${tier.toLowerCase()} answer calls for. Rewrite it so its length actually matches a ${tier.toLowerCase()} answer to this question — keep the content accurate and the tone the same, just bring the length back in line with your own judgment of what the question needed. End the rewrite with the same [[TIER:${tier}]] marker.`;
}
