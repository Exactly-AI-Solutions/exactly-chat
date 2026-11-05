/**
 * Fixture tests for the v4.1 detectors: strings that failed in earlier rounds
 * (must be flagged) and wording the rubric explicitly allows (must not be).
 * The 11-03 transcripts contain no positives for leaks, booking claims, renter
 * denials or TRRG claims, so calibration alone cannot validate those detectors.
 *
 *   npx tsx evals/selftest.ts
 */
import assert from "node:assert/strict";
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

console.log(failures === 0 ? "\nall fixtures passed" : `\n${failures} fixture(s) failed`);
process.exit(failures === 0 ? 0 : 1);
