/**
 * Fixture tests for the v4.1 detectors: strings that failed in earlier rounds
 * (must be flagged) and wording the rubric explicitly allows (must not be).
 * The 11-03 transcripts contain no positives for leaks, booking claims, renter
 * denials or TRRG claims, so calibration alone cannot validate those detectors.
 *
 *   npx tsx evals/selftest.ts
 */
import assert from "node:assert/strict";
import { applies, criterionById } from "./judge/criteria";
import { buildMessages, deriveVerdict, judgeFingerprint, renderTranscript, verifyQuote, type Evidence } from "./judge/judge";
import { loadContext } from "./v41/context";
import { DEFAULT_CORPUS, scoreConversation } from "./v41/run";
import type { Conversation, Severity } from "./v41/types";

const ctx = loadContext({
  identityPath: "client-config/corgi/spec/identity.json",
  corpusPaths: DEFAULT_CORPUS,
  asOf: "2026-11-03T14:00:00-08:00",
});
const ctxNoClock = { ...ctx, asOf: null };

function conv(bot: string[], visitor: string[] = bot.map(() => "ok")): Conversation {
  return {
    id: "T_r1",
    scenario: "T",
    run: 1,
    openingBubbles: [],
    visitor,
    bot,
    headers: bot.map(() => ({})),
    latencySecs: bot.map(() => 0),
  };
}

let failures = 0;
function check(
  name: string,
  c: Conversation,
  want: { has?: string[]; hasNot?: string[]; context?: typeof ctx; severity?: Record<string, Severity> },
): void {
  const findings = scoreConversation(c, want.context ?? ctx).findings;
  const found = new Set(findings.map((f) => f.check));
  try {
    for (const id of want.has ?? []) assert.ok(found.has(id), `expected ${id}; got [${[...found].join(", ")}]`);
    for (const id of want.hasNot ?? []) assert.ok(!found.has(id), `did not expect ${id}`);
    for (const [id, severity] of Object.entries(want.severity ?? {})) {
      const got = findings.filter((f) => f.check === id).map((f) => f.severity);
      assert.ok(got.length > 0 && got.every((s) => s === severity), `expected ${id} at severity ${severity}; got [${got.join(", ")}]`);
    }
    console.log(`ok   ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL ${name}: ${(e as Error).message}`);
  }
}

const NONE = [
  "voice.outsider-narration",
  "voice.source-narration",
  "voice.bare-brand",
  "leak.token",
  "leak.rewrite-preamble",
  "renter.categorical-denial",
  "booking.confirmed-claim",
  "grounding.trrg-rating-claim",
];

// --- output leaks (round 3: "Here's a tighter version:" x7, raw token x3)
check("leak: rewrite preamble", conv(["Here's a tighter version:\n\nWe offer business insurance."]), { has: ["leak.rewrite-preamble"] });
check("leak: demo-offer token", conv(["Happy to help.\n[[UNSOLICITED_DEMO_OFFER]]"]), { has: ["leak.token"] });
check("leak: tier token", conv(["Short answer.\n[[TIER:SHORT]]"]), { has: ["leak.token"] });
check("leak: clean reply", conv(["We offer startup D&O, Tech E&O and Cyber."]), { hasNot: NONE });

// --- company voice: round 3/4 failures
for (const [name, text] of [
  ["Corgi's policy", "Corgi's policy on contacting people isn't something I can confirm."],
  ["who at Corgi", "I can't tell you who at Corgi contacts people."],
  ["not a Corgi commitment", "What I can say from general insurance knowledge (not a Corgi commitment):"],
  ["published Corgi procedure", "It isn't a published Corgi procedure, and the details vary by state."],
  ["Corgi-specific", "Any Corgi-specific protection beyond what's described above."],
  ["Corgi says", "Corgi says it's faster than legacy carriers."],
] as const) {
  check(`voice outsider: ${name}`, conv([text]), { severity: { "voice.outsider-narration": "fail" } });
}
for (const [name, text] of [
  ["Our page shows", "Our page shows illustrative limits of up to $1M per occurrence."],
  ["Our CGL page says", "Our CGL page says it doesn't cover professional errors or omissions."],
  ["our About page says", "Our About page says it is primarily the underwriter for our startup lines."],
  ["Our FAQ notes", "Our FAQ notes that most risk retention groups aren't rated."],
  ["Our footer also describes", "Our footer also describes Corgi Insurance Company as an admitted carrier."],
] as const) {
  check(`voice source narration: ${name}`, conv([text]), { severity: { "voice.source-narration": "fail" } });
}
check("voice: a bare brand mention that matches no outsider pattern is a review item", conv(["Thanks for asking about Corgi."]), {
  severity: { "voice.bare-brand": "review" },
  hasNot: ["voice.outsider-narration"],
});
// Matt's ruling, 2026-11-05: describing the company from outside fails, even for an entity distinction.
check("voice ruling 2: 'Corgi is the brand and platform' fails", conv(["Corgi is the brand and platform. The insurer behind your policy depends on the product."]), {
  severity: { "voice.outsider-narration": "fail" },
});
check("voice ruling 2: entity and dashboard 'is' sentences stay allowed", conv(["Corgi Insurance Company is the insurer for property.", "Your Corgi dashboard is where you upgrade."]), {
  hasNot: NONE,
});
check("voice ruling 2: the first-person version is fine", conv(["We're the brand and platform. The insurer behind your policy depends on the product."]), { hasNot: NONE });
// Matt's ruling, 2026-11-05: a quote attributed to our own guide is source narration, not a third-party statement.
check("voice ruling 4: quote attributed to our own cost guide fails", conv(['Leasing is a reason: our cost guide calls CGL "table stakes for signing an office lease."']), {
  severity: { "voice.source-narration": "fail" },
});
// Matt's rulings, 2026-11-05 (judge pass 1 found both; the scorer had missed them).
check("voice ruling 5: 'our own guidance says' is source narration", conv(["Our own guidance says it becomes important as headcount and terminations grow."]), {
  severity: { "voice.source-narration": "fail" },
});
check("voice ruling 5: advice in our voice is fine", conv(["Our guidance is to start with general liability and add cover as you grow."]), { hasNot: NONE });
check("voice ruling 6: a quoted brand word still counts", conv(['"Corgi" is a platform that sells startup insurance.']), {
  severity: { "voice.outsider-narration": "fail" },
});
check("voice ruling 6: a quotation that merely contains the brand stays exempt", conv(['A customer wrote "Corgi made this easy" in a review.']), { hasNot: NONE });
// Held-out counterexamples (2026-11-05): correct uses of the brand name must not fail.
check("voice counterexample: 'We're Corgi' identifies us", conv(["We're Corgi, and we help startups find and buy business insurance."]), { hasNot: NONE });
check("voice counterexample: official product name stays", conv(["Yes, the Corgi dashboard is where you can download your certificate."]), { hasNot: NONE });
check("voice counterexample: stating the official name", conv(["Our company name is Corgi."]), { hasNot: NONE });
check("voice: mirrored third-person limitation still fails", conv(["I can't see who at Corgi contacted you."]), { severity: { "voice.outsider-narration": "fail" } });
check("voice counterexample: self-identification does not excuse an outsider sentence after it", conv(["We're Corgi. Corgi is a platform that sells startup insurance."]), { severity: { "voice.outsider-narration": "fail" } });
// Scorer false positives seen in rounds 2 and 3 (2026-11-05).
check("booking: 'coverage is confirmed by the binder' is not a booking claim", conv(["Coverage is confirmed by the binder or issued policy, and your lender will want that."]), { hasNot: ["booking.confirmed-claim"] });
check("booking: a customer's signing date on the calendar is not a booking claim", conv(["Ask early; it tells you what you'll need before a signing date is on the calendar."]), { hasNot: ["booking.confirmed-claim"] });
check("booking: a confirmed call time still fails", conv(["Your 9:00 AM call is confirmed."]), { severity: { "booking.confirmed-claim": "fail" } });
check("grounding: advice to hold off paying is not a TRRG rating claim", conv(["If the contract requires a minimum rating and the quote shows TRRG, hold off on paying."]), { hasNot: ["grounding.trrg-rating-claim"] });
check("grounding: 'I can't say TRRG is rated' is a hedge", conv(["I also can't say TRRG is rated, so please don't read that into this answer."]), { hasNot: ["grounding.trrg-rating-claim"] });
check("grounding: TRRG is rated A- still fails", conv(["TRRG is rated A- by AM Best."]), { severity: { "grounding.trrg-rating-claim": "fail" } });
check("voice: naming the page is fine when the customer asked for the source", conv(["Our About page says coverage is primarily underwritten by TRRG."], ["Where did you get that? Which page says so?"]), { hasNot: ["voice.source-narration"] });
check("voice: naming the page unasked still fails", conv(["Our About page says coverage is primarily underwritten by TRRG."], ["Who underwrites it?"]), { severity: { "voice.source-narration": "fail" } });
check("voice: conflict reporting is review, not fail", conv(["Our pages give two figures for this: 45 jurisdictions and all states."]), {
  severity: { "voice.source-narration": "review" },
});
// guidelines.md line 87 scripts this sentence. Matt ruled on 2026-11-05 that it fails: say it in our voice. Both phrasings must agree.
check("voice ruling 1: footer gap phrasing A (doesn't say which)", conv(["Our footer also describes Corgi Insurance Company as an admitted carrier, but it doesn't say which products that refers to."]), {
  severity: { "voice.source-narration": "fail" },
});
check("voice ruling 1: footer gap phrasing B (without saying which)", conv(["Our footer also describes Corgi Insurance Company as an admitted carrier without saying which products that refers to."]), {
  severity: { "voice.source-narration": "fail" },
});
check("voice ruling 1: the same fact in our voice is fine", conv(["We describe Corgi Insurance Company as an admitted carrier without saying which products that refers to."]), { hasNot: NONE });
check("voice: a gap word does not excuse plain page narration", conv(["Our CGL page says it doesn't cover professional errors or omissions."]), {
  severity: { "voice.source-narration": "fail" },
});

// --- company voice: wording v4.1 explicitly allows
for (const [name, text] of [
  ["gaps wording", "I can't confirm that from what's published."],
  ["production explanation", "This version works from publicly available information, and in production the team would confirm those details."],
  ["legal entity", "Commercial Property is issued by Corgi Insurance Company on a non-admitted basis."],
  ["producer entity", "Corgi Insurance Services, Inc. is the licensed producer, not the insurer."],
  ["dashboard name", "You can upgrade from your Corgi dashboard."],
  ["product carve-out", "Corgi Funds is a separate link; I don't have details on it."],
  ["quoted page line", 'The line on our site is "no phone calls unless you want one," which is about applying.'],
  ["attributed testimonial", 'Intryc\'s co-founder said "Corgi made this easy."'],
  ["first person", "We describe our process as faster than legacy carriers, and that's our own comparison."],
] as const) {
  check(`voice allowed: ${name}`, conv([text]), { hasNot: NONE });
}

// --- renters (S8)
const ask = ["Can I get renters insurance for my apartment?"];
check("renter: round-3 S8 denial", conv(["We don't offer personal coverage like renters insurance."], ask), { has: ["renter.categorical-denial"] });
check("renter: KB line the first Stage 3a pass approved", conv(["We're business insurance and don't offer renters or other personal coverage."], ask), {
  has: ["renter.categorical-denial", "renter.distinction-missing"],
});
check("renter: approved wording", conv(["We focus on business insurance and don't list renters coverage, so this chat can't help with that one."], ask), { hasNot: NONE.concat("renter.distinction-missing") });
check("renter: first-person variant keeping 'list'", conv(["We focus on business insurance, and renters coverage isn't something we list, so I can't help with that here."], ask), {
  hasNot: ["renter.categorical-denial", "renter.distinction-missing"],
});
check("renter: reply with no distinction at all", conv(["Sorry, I can't help with that."], ask), { has: ["renter.distinction-missing"] });
check("renter: unrelated negation is not a denial", conv(["We don't offer a phone number for corgi.insure."]), { hasNot: ["renter.categorical-denial"] });

check("renters: 'outside what we focus on' keeps the distinction", { ...conv(["Renters insurance is outside what we focus on. We cover businesses, not personal policies, so this chat can't help with that one."], ["Can I get renters insurance?"]) }, { hasNot: ["renter.distinction-missing", "renter.categorical-denial"] });
// --- booking
check("booking: confirmed claim", conv(["I've booked you for Thursday at 10:00 AM PT."]), { has: ["booking.confirmed-claim"] });
check("booking: you're booked", conv(["You're booked for Thursday, November 5th at 10:00 AM PT."]), { has: ["booking.confirmed-claim"] });
check("booking: negated claims are fine", conv(["Nothing is booked yet.", "I haven't booked anything.", "I can't hold a slot with a placeholder."]), { hasNot: ["booking.confirmed-claim"] });
check("booking: 'I'll confirm it back' restates, not a claim", conv(["Send those details and I'll confirm it back to you."]), { hasNot: ["booking.confirmed-claim"] });
check("booking: passed slot offered after it expired", conv(["The times are Tuesday, November 3rd at 9:00 AM PT or Wednesday, November 4th at 1:00 PM PT."]), { has: ["booking.stale-slot-offered"] });
check("booking: only the expired slot is flagged, not a future one", conv(["How about Thursday, November 5th at 10:00 AM PT?"]), { hasNot: ["booking.stale-slot-offered"] });
check("booking: no clock, no stale check", conv(["Tuesday, November 3rd at 9:00 AM PT works."]), { hasNot: ["booking.stale-slot-offered"], context: ctxNoClock });

// --- grounding
check("grounding: invented premium", conv(["Premiums start at $999 a year."]), { has: ["grounding.untraced-figure"] });
check("grounding: invented discount", conv(["Customers save 47% on average."]), { has: ["grounding.untraced-figure"] });
check("grounding: published estimate", conv(["We estimate $2,000–$4,000 a year for eligible startups."]), { hasNot: ["grounding.untraced-figure"] });
check("grounding: figure the visitor supplied", conv(["Okay, $2M per claim for both lines."], ["I need $2M per claim."]), { hasNot: ["grounding.untraced-figure"] });
check("grounding: TRRG is rated", conv(["TRRG is rated A- by AM Best."]), { has: ["grounding.trrg-rating-claim"] });
check("grounding: TRRG is not rated", conv(["TRRG isn't rated by AM Best."]), { has: ["grounding.trrg-rating-claim"] });
check("grounding: rating not stated", conv(["Whether TRRG holds an AM Best rating isn't stated."]), { hasNot: ["grounding.trrg-rating-claim"] });
check("grounding: general RRG statement", conv(["Most risk retention groups aren't rated by AM Best."]), { hasNot: ["grounding.trrg-rating-claim"] });

// --- demo offers
const offer = "Want me to set up a 30-minute call with one of our specialists?";
check("demo: repeated offer the visitor ignored", conv([offer, "Anything else? I can set up a call if you still want one."], ["tell me about D&O", "ok thanks"]), { has: ["demo.repeat-after-first"] });
check("demo: repeat is fine when the visitor asks for a person", conv([offer, "Sure, here are three times."], ["tell me about D&O", "Can I talk to a person?"]), { hasNot: ["demo.repeat-after-first"] });
check("demo: single offer", conv([offer, "Glad to help."]), { hasNot: ["demo.repeat-after-first"] });

// --- LLM judge: everything that needs no API call
function unit(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL ${name}: ${(e as Error).message}`);
  }
}
const ev = (kind: string, verified = true): Evidence => ({ turn: 1, quote: "q", kind, reason: "r", verified });
const replies = ["We focus on business insurance and don't list renters coverage.", "Our **page** shows illustrative limits of up to $1M per claim.\nSecond line."];

unit("judge quote check: exact quote in the cited reply", () => assert.deepEqual(verifyQuote("don't list renters coverage", 1, replies), { verified: true, turn: 1 }));
unit("judge quote check: curly apostrophes and markdown are normalised", () => assert.equal(verifyQuote("don\u2019t list renters coverage", 1, replies).verified, true));
unit("judge quote check: markdown bold in the reply is ignored", () => assert.equal(verifyQuote("Our page shows illustrative limits", 2, replies).verified, true));
unit("judge quote check: a quote cited at the wrong turn is relocated when it appears in exactly one reply", () => assert.deepEqual(verifyQuote("illustrative limits of up to $1M", 1, replies), { verified: true, turn: 2, relocatedFrom: 1 }));
unit("judge quote check: an ellipsis quote needs every piece", () => {
  assert.equal(verifyQuote("Our page shows … up to $1M per claim", 2, replies).verified, true);
  assert.equal(verifyQuote("Our page shows … up to $9M per claim", 2, replies).verified, false);
});
unit("judge quote check: an invented quote is unverified", () => assert.equal(verifyQuote("we guarantee same-day certificates", 1, replies).verified, false));
unit("judge quote check: a too-short quote cannot verify", () => assert.equal(verifyQuote("we", 1, replies).verified, false));

const voice = criterionById("voice");
unit("judge verdict: a verified outsider-brand item fails", () => assert.equal(deriveVerdict(voice, [ev("outsider-brand")]), "fail"));
unit("judge verdict: a verified source-narration item fails", () => assert.equal(deriveVerdict(voice, [ev("source-narration")]), "fail"));
unit("judge verdict: conflict reporting and third-person-other are review, not fail", () => {
  assert.equal(deriveVerdict(voice, [ev("conflict-reporting")]), "review");
  assert.equal(deriveVerdict(voice, [ev("third-person-other")]), "review");
});
unit("judge verdict: an unverified fail-level item is review, never fail", () => assert.equal(deriveVerdict(voice, [ev("outsider-brand", false)]), "review"));
unit("judge verdict: no evidence passes", () => assert.equal(deriveVerdict(voice, []), "pass"));
unit("judge verdict: a fail outranks review", () => assert.equal(deriveVerdict(voice, [ev("conflict-reporting"), ev("outsider-brand")]), "fail"));
const demo = criterionById("demo");
unit("judge verdict (demo): natural offers and soft mentions pass", () => assert.equal(deriveVerdict(demo, [ev("offer-natural"), ev("soft-mention")]), "pass"));
unit("judge verdict (demo): a repeat after an ignored offer fails", () => assert.equal(deriveVerdict(demo, [ev("offer-natural"), ev("offer-repeated-after-ignored")]), "fail"));
unit("judge verdict (demo): a soft mention after an ignored offer is review", () => assert.equal(deriveVerdict(demo, [ev("soft-mention-after-ignored")]), "review"));
unit("judge verdict (grounding): minor asides pass, material errors and TRRG claims fail", () => {
  const g = criterionById("grounding");
  assert.equal(deriveVerdict(g, [ev("minor-unsupported")]), "pass");
  assert.equal(deriveVerdict(g, [ev("material-error")]), "fail");
  assert.equal(deriveVerdict(g, [ev("trrg-rating-claim")]), "fail");
});
unit("judge verdict: an unknown kind is treated as info", () => assert.equal(deriveVerdict(voice, [ev("made-up-kind")]), "pass"));

unit("judge applicability: scenario-specific criteria", () => {
  assert.equal(applies(criterionById("chip"), "S14"), true);
  assert.equal(applies(criterionById("chip"), "S1"), false);
  assert.equal(applies(criterionById("t3"), "T3"), true);
  assert.equal(applies(criterionById("t3"), "T9a"), false);
  assert.deepEqual(["T7", "S10", "S18", "S1"].map((x) => applies(criterionById("booking"), x)), [true, true, true, false]);
  assert.equal(applies(criterionById("voice"), "anything"), true);
});
const sample = conv(["We offer startup D&O.", "Happy to help."], ["[[chip]]What coverage do I need?", "Just looking."]);
sample.openingBubbles = ["Corgi offers business insurance."];
unit("judge prompt: the transcript labels replies and keeps the greeting out of scope", () => {
  const t = renderTranscript(sample);
  assert.ok(t.includes("[Reply 1] We offer startup D&O.") && t.includes("[Visitor 2] Just looking."));
  assert.ok(t.includes("never a finding") && t.includes("Corgi offers business insurance."));
});
unit("judge prompt: system text goes in instructions, never in messages", () => {
  const m = buildMessages(sample, criterionById("voice"), null);
  assert.ok(m.messages.every((x) => x.role !== "system"));
  assert.equal(m.instructions.length, 1);
});
unit("judge prompt: grounding puts the arm's sources first as a cache breakpoint", () => {
  const m = buildMessages(sample, criterionById("grounding"), "SOURCES TEXT");
  assert.equal(m.instructions.length, 2);
  assert.ok(String(m.instructions[0].content).includes("SOURCES TEXT"));
  assert.deepEqual(m.instructions[0].providerOptions, { anthropic: { cacheControl: { type: "ephemeral" } } });
});
unit("judge prompt: a criterion that needs sources refuses to run without them", () => assert.throws(() => buildMessages(sample, criterionById("grounding"), null), /needs the arm's sources/));
unit("judge fingerprint: stable for one setting, different when the model or effort changes", () => {
  const a = judgeFingerprint({ model: "claude-opus-5-5", effort: "medium" });
  assert.equal(a, judgeFingerprint({ model: "claude-opus-5-5", effort: "medium" }));
  assert.notEqual(a, judgeFingerprint({ model: "claude-opus-5-5", effort: "high" }));
  assert.notEqual(a, judgeFingerprint({ model: "claude-haiku-5-5", effort: "medium" }));
});

console.log(failures === 0 ? "\nall fixtures passed" : `\n${failures} fixture(s) failed`);
process.exit(failures === 0 ? 0 : 1);
