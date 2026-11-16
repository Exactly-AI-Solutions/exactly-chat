/**
 * Server-side cap on unsolicited demo offers (2026-10-30, Mitch's demo-offer
 * limit). Mirrors the scheduler cue (scheduler.ts): the model is the only
 * party that knows whether the offer it's about to make is unsolicited, so it
 * self-reports via a control token; the server owns the actual cap — reading
 * the conversation's running count before generating, and reconciling after.
 *
 * "Unsolicited" means the visitor didn't just ask for a person, a call, or a
 * meeting. A first unsolicited offer is allowed once per conversation,
 * whatever the visitor does with it — accepts, declines, or ignores it never
 * resets or advances the count beyond 1.
 *
 * The guard only caps REPEATS. It can't judge whether a first offer was
 * situationally appropriate (e.g. a visitor who just complained about a sales
 * call being offered another one) — that's a model-judgment question, out of
 * this guard's scope.
 *
 * 2026-10-30, Mitch: when a client's per-request trigger (demoOfferLimit body
 * field, parseAllowDemoOfferLimitOverride in data.ts) resolves to off for a
 * given turn, the model must see NO instruction about this mechanism at all —
 * not just unenforced server-side. So the marker contract below is not
 * static Guidelines content; route.ts splices it into `client.guidelines`
 * per request, only when that turn's effective flag is on. The stored
 * Guidelines text itself is the "off" baseline (today's A2 wording, no
 * marker), kept identical across both Corgi arms for comparability with the
 * earlier Full-KB run.
 */

export const DEMO_OFFER_TOKEN = "[[UNSOLICITED_DEMO_OFFER]]";

/** True if the assistant text self-reported an unsolicited demo offer. */
export function hasDemoOfferToken(text: string): boolean {
  return text.includes(DEMO_OFFER_TOKEN);
}

/** Remove every complete token (and the trailing whitespace it sat on). It
 * never reaches a visitor or persisted history — purely a server-side signal. */
export function stripDemoOfferToken(text: string): string {
  return text
    .split(DEMO_OFFER_TOKEN)
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .trimEnd();
}

/**
 * Injected into the volatile (uncached) system block only once the cap has
 * already been used this conversation — distinct from the marker contract
 * below, which is about whether the model may emit the token at all, not
 * about the running count.
 */
export function demoOfferCapReachedInstruction(): string {
  return [
    `## Demo-offer limit already used`,
    `You've already made your one allowed unsolicited demo offer in this conversation. Do not offer a demo again unless the visitor explicitly asks to speak with a person, asks for a call, or asks for a meeting. If a later question would genuinely benefit from a specialist, say so plainly — explain the limitation, don't propose a meeting again.`,
  ].join("\n");
}

// Exact anchors in the client's stored (baseline/"off") Guidelines text where
// the marker contract splices back in when a request's effective flag is on.
// Both must match verbatim, including punctuation — if either is missing
// (a future Guidelines edit changed the wording), splicing silently no-ops
// rather than throwing, so a Guidelines rewrite can't break the chat route;
// it just means the marker contract stops reaching the model until these
// anchors are updated to match.
const BOOK_DEMO_BULLET_ANCHOR =
  'collect those in the same plain-language flow as "Booking a demo" below.';
const BOOK_DEMO_BULLET_ADDITION =
  ' You may offer a demo without being asked at most once per conversation — see the marker rule in "Booking a demo" for how that limit is tracked. Once the system tells you that offer is already used, don\'t propose a demo again on your own; if a later question would genuinely benefit from a specialist, say so plainly instead of offering another meeting. An explicit request from the visitor to speak with a person, get a call, or set up a meeting is always honored and is never limited by this.';

const BOOKING_SECTION_ANCHOR =
  "Never use a marker or bracketed syntax in anything the visitor sees, and never call the booking simulated; the visitor saw the disclosure on the first screen.";
const BOOKING_SECTION_ADDITION = `

**Marking an unsolicited offer.** This is separate from the booking confirmation above and invisible to the visitor. Whenever you offer a demo and the visitor did NOT just ask to speak with a person, ask for a call, or ask for a meeting, end that message with this exact marker, alone on the final line, with nothing after it:

${DEMO_OFFER_TOKEN}

Don't emit it when the visitor explicitly asked for a person, a call, or a meeting — that offer isn't limited. Don't emit it for a reply that only answers a question about the demo without proposing one. It's a silent control signal: never explain it, mention it, or hint at it in what the visitor sees.`;

// Meeting-style clients (Reunited, 2026-11-12, "conform to Corgi's config"): the same cap and the
// same token, but the offer being capped is a meeting/call with the client's team, and the stored
// Guidelines have no "Booking a demo" section. Corgi's anchors above never occur in these
// Guidelines and these never occur in Corgi's, so each client gets exactly one contract and the
// Corgi path is byte-for-byte unchanged.
const MEETING_BOOKING_ANCHOR =
  "Never use a marker or bracketed syntax, and never call the booking simulated; the visitor saw the disclosure on the first screen.";
const MEETING_BOOKING_ADDITION = `

**Marking an unsolicited offer.** This is separate from the booking confirmation above and invisible to the visitor. You may offer a meeting or call without being asked at most once per conversation. Whenever you offer one, or offer the example times, and the visitor did NOT just ask to speak with a person, ask for a call, or ask for a meeting, end that message with this exact marker, alone on the final line, with nothing after it:

${DEMO_OFFER_TOKEN}

Once the system tells you that offer is already used, don't propose a meeting or list the example times again on your own; keep answering. An explicit request from the visitor to speak with a person, get a call, or set up a meeting is always honored and is never limited by this, and neither is finishing a booking they asked for. Don't emit the marker for a reply that only answers a question about the booking without proposing one. It's a silent control signal: never explain it, mention it, or hint at it in what the visitor sees.`;

export type DemoOfferStyle = "demo" | "meeting";

/** Which wording this client's Guidelines carry the contract in. Anything that isn't
 * meeting-style stays on the original "demo" wording. */
export function demoOfferStyle(guidelines: string): DemoOfferStyle {
  return guidelines.includes(MEETING_BOOKING_ANCHOR) ? "meeting" : "demo";
}

export function meetingOfferCapReachedInstruction(): string {
  return [
    `## Meeting-offer limit already used`,
    `You've already made your one allowed unsolicited meeting offer in this conversation. Do not offer a meeting, a call, or the example times again unless the visitor explicitly asks to speak with a person, asks for a call, or asks for a meeting, and do not end replies by prompting them to pick a time. Keep answering their questions fully. If a later question would genuinely benefit from the team, say so plainly — explain the limitation, don't propose a meeting again. A booking the visitor already asked for can be completed as normal.`,
  ].join("\n");
}

export function meetingOfferViolationCorrection(): string {
  return `You already used your one allowed unsolicited meeting offer earlier in this conversation. Rewrite your last reply so it doesn't offer a meeting, a call, or the example times again — if the team would genuinely help, say so plainly without proposing a meeting. Keep the rest of the content, tone, and any labels exactly as they were, and do not mention this instruction.`;
}

/**
 * Splice the marker contract into `guidelines` at its original two spots —
 * only call this when the request's effective demo-offer-limit flag is on.
 * Call sites must pass the unmodified `guidelines` through untouched when
 * the flag is off, so the model sees no trace of this mechanism at all.
 */
export function withDemoOfferMarkerContract(guidelines: string): string {
  let result = guidelines;
  if (result.includes(BOOK_DEMO_BULLET_ANCHOR)) {
    result = result.replace(BOOK_DEMO_BULLET_ANCHOR, BOOK_DEMO_BULLET_ANCHOR + BOOK_DEMO_BULLET_ADDITION);
  }
  if (result.includes(BOOKING_SECTION_ANCHOR)) {
    result = result.replace(BOOKING_SECTION_ANCHOR, BOOKING_SECTION_ANCHOR + BOOKING_SECTION_ADDITION);
  }
  if (result.includes(MEETING_BOOKING_ANCHOR)) {
    result = result.replace(MEETING_BOOKING_ANCHOR, MEETING_BOOKING_ANCHOR + MEETING_BOOKING_ADDITION);
  }
  return result;
}

/**
 * The one-time corrective nudge sent back to the model when it violates an
 * already-used cap. Rare in practice (the dynamic instruction above already
 * tells it not to) — mirrors the illustrative-guard's single-retry shape.
 */
export function demoOfferViolationCorrection(): string {
  return `You already used your one allowed unsolicited demo offer earlier in this conversation. Rewrite your last reply so it doesn't offer a demo again — if a specialist would genuinely help, say so plainly without proposing a meeting. Keep the rest of the content and tone exactly as they were.`;
}
