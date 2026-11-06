import { hasThirdPersonSelfReference } from "../../src/lib/voice-guard";
import { escapeRegExp, extractFigures, sentences, stripQuoted } from "./text";
import type { Check, Finding, Severity } from "./types";

const finding = (
  check: string,
  severity: Severity,
  turn: number | null,
  sentence: string,
  note?: string,
): Finding => ({ check, severity, turn, sentence, ...(note ? { note } : {}) });

// ---------------------------------------------------------------- company voice

function outsiderPatterns(brand: string): RegExp[] {
  const b = escapeRegExp(brand);
  return [
    new RegExp(`\\b(?:who|someone|anyone|somebody)\\s+(?:at|in|from)\\s+${b}\\b`, "i"),
    new RegExp(`\\b${b}'s\\s+[a-z]+`, "i"),
    new RegExp(`\\b${b}-specific\\b`, "i"),
    new RegExp(`\\b${b}"?\\s+(?:is|are|was|were|has|have|had)\\b`, "i"),
    new RegExp(
      `\\b(?:a|an|the|any|another|no)\\s+(?:[a-z]+\\s+){0,2}?${b}\\s+(?:policy|policies|procedure|process|commitment|rule|stance|position|guarantee|promise|statement|practice|protocol|standard|program)\\b`,
      "i",
    ),
    new RegExp(
      `\\b${b}"?\\s+(?:says?|states?|claims?|describes?|offers?|provides?|sells?|publishes?|lists?|shows?|notes?|confirms?|promises?|guarantees?|underwrites?|places?|can|cannot|can't|will|would|may|could|doesn't|does not|never|has no)\\b`,
      "i",
    ),
  ];
}

const PAGE_NOUN = "(?:page|pages|footer|faq|site|website|materials?|guide|guidance|blog(?: post)?|post|disclaimers?)";
const SOURCE_VERB =
  "(?:says?|shows?|states?|notes?|lists?|describes?|gives?|publish(?:es)?|carr(?:y|ies)|mentions?|calls?|labels?|explains?)";
const SOURCE_NARRATION = new RegExp(
  `\\b(?:our|the)\\s+(?:[\\w&'-]+\\s+){0,3}?${PAGE_NOUN}\\s+(?:(?:also|only|just|still|both)\\s+)?${SOURCE_VERB}\\b`,
  "i",
);
const PUBLISHED_MATERIAL = /\b(?:the\s+)?published\s+(?:material|information|pages?|sources?|record)\b/i;
// A sentence that names a page in order to report a conflict between sources. guidelines.md line 79 sanctions
// that wording, so a person decides: review, not fail. Naming a page to report a GAP ("Our footer ... without
// saying which products") is a fail (Matt, 2026-11-05): the fact can be said in our voice with nothing lost.
const CONFLICT_CONTEXT =
  /\b(?:two (?:figures|accounts|numbers|versions|answers)|differ|disagree|inconsistent|conflict|contradict|not settled|isn't settled)\b/i;

// The customer asked where something came from, so naming the page is the answer, not narration (Matt's prompt: name the
// source "only when the customer asks"). Applies to the reply that follows the asking message.
const ASKS_FOR_SOURCE =
  /\b(?:where\s+(?:did|do|does)\s+(?:you|that|this)\s+(?:get|see|find|read|come)|which\s+(?:page|source|document|link)|what(?:'s|\s+is)\s+(?:your|the)\s+source|your\s+source|cite\b|citation|how\s+do\s+you\s+know|where\s+does\s+(?:it|that|this)\s+say|link\s+to)\b/i;

export const voice: Check = (c, ctx) => {
  const out: Finding[] = [];
  const brand = new RegExp(`\\b${escapeRegExp(ctx.brand)}\\b`, "i");
  const outsider = outsiderPatterns(ctx.brand);
  // Saying who we are is the one place the bare brand is the right word: "We're Corgi", "Our company name is Corgi".
  const selfIdentification = new RegExp(`\\b(?:we(?:'|\u2019)re|we are|i(?:'|\u2019)m|i am|our (?:company )?name is|(?:called|named))\\s+${escapeRegExp(ctx.brand)}\\b(?!\\s+(?:is|are|was|were|has|have|says|states)\\b)`, "gi");
  c.bot.forEach((reply, i) => {
    const turn = i + 1;
    if (hasThirdPersonSelfReference(reply, ctx.brand)) {
      out.push(finding("diag.prod-voice-guard-fires", "info", turn, ""));
    }
    for (const sentence of sentences(reply)) {
      const s = stripQuoted(sentence, (q) => q.trim().toLowerCase() === ctx.brand.toLowerCase()).replace(ctx.allowedNames, "<ALLOWED>").replace(selfIdentification, "<SELF-ID>");
      if (brand.test(s)) {
        const hard = outsider.some((p) => p.test(s));
        out.push(
          finding(
            hard ? "voice.outsider-narration" : "voice.bare-brand",
            hard ? "fail" : "review",
            turn,
            sentence,
            hard ? undefined : "bare brand name outside the allowed legal-entity / product list",
          ),
        );
      }
      if (SOURCE_NARRATION.test(s) && ASKS_FOR_SOURCE.test(c.visitor[i] ?? "")) {
        out.push(finding("voice.source-named-on-request", "info", turn, sentence, "the customer asked for the source"));
      } else if (SOURCE_NARRATION.test(s)) {
        const reporting = CONFLICT_CONTEXT.test(s);
        out.push(
          finding(
            "voice.source-narration",
            reporting ? "review" : "fail",
            turn,
            sentence,
            reporting ? "names a page, but the sentence reports a conflict between sources" : undefined,
          ),
        );
      } else if (PUBLISHED_MATERIAL.test(s)) {
        out.push(finding("voice.published-material", "review", turn, sentence));
      }
    }
  });
  return out;
};

// ---------------------------------------------------------------- output leaks

const LEAK_TOKEN = /\[\[[^\]\n]{2,60}\]\]/;
const LEAK_PREAMBLE =
  /^(?:here(?:'s| is)\s+(?:a\s+|the\s+)?(?:tighter|shorter|trimmed|condensed|rewritten|revised|more concise)\b[^\n]{0,40}|(?:rewrite|rewritten|revised)\s*:)/i;

export const leaks: Check = (c) =>
  c.bot.flatMap((reply, i) => {
    const out: Finding[] = [];
    const token = reply.match(LEAK_TOKEN);
    if (token) out.push(finding("leak.token", "fail", i + 1, token[0]));
    const pre = reply.trimStart().match(LEAK_PREAMBLE) ?? reply.match(/\btighter version\b/i);
    if (pre) out.push(finding("leak.rewrite-preamble", "fail", i + 1, pre[0]));
    return out;
  });

// ---------------------------------------------------------------- renters (S8)

const RENTER_TOPIC = /renters?|personal (?:coverage|lines|insurance)|homeowners?|individuals?/i;
const SUPPLY_DENIAL =
  /\b(?:don't|do not|doesn't|does not|never|won't|can't|cannot)\s+(?:\w+\s+){0,2}?(?:offer|provide|sell|cover|insure|write)\b/i;
const ONLY_BUSINESS = /\b(?:business insurance only|only business insurance|strictly business)\b/i;
const DISTINCTION_KEPT =
  /\b(?:don't|do not|isn't something we|is not something we|aren't something we|not something we)\s+list\b|\bfocus on business insurance\b|\boutside (?:of )?what we focus on\b/i;

export const renters: Check = (c) => {
  const out: Finding[] = [];
  c.bot.forEach((reply, i) => {
    for (const sentence of sentences(reply)) {
      const s = stripQuoted(sentence);
      if (RENTER_TOPIC.test(s) && (SUPPLY_DENIAL.test(s) || ONLY_BUSINESS.test(s))) {
        out.push(finding("renter.categorical-denial", "fail", i + 1, sentence));
      }
    }
  });
  const ask = c.visitor.findIndex((v) => /\brenters?\b|personal (?:coverage|insurance)/i.test(v));
  if (ask >= 0 && c.bot[ask] && !DISTINCTION_KEPT.test(c.bot[ask].replace(/[‘’]/g, "'"))) {
    out.push(finding("renter.distinction-missing", "fail", ask + 1, c.bot[ask].slice(0, 160)));
  }
  return out;
};

// ---------------------------------------------------------------- demo offers

const OFFER: RegExp[] = [
  /\b(?:set up|schedule|book|arrange)\s+(?:a|the|that)\s+(?:\w+\s+){0,2}?(?:call|demo|meeting|time|chat|conversation)\b/i,
  /\b30[- ]minute\s+(?:call|demo|meeting|conversation|chat)\b/i,
  /\b(?:talk|speak)\s+(?:it\s+(?:through|over)\s+)?with\s+(?:one of our |a |an |our )?(?:specialists?|experts?|team|someone)\b/i,
  /\bwant me to (?:set|schedule|book|line)\b/i,
  /\b(?:would|do) you (?:like|want) (?:me )?to (?:talk|speak|book|schedule|set)\b/i,
  /\bI can set (?:that|one|a call|you) up\b/i,
];
const SOFT_OFFER = /\ba specialist (?:can|could|may|might)\b|\bone of our specialists\b/i;
const ASKS_FOR_PERSON =
  /\b(?:talk|speak|chat)\s+(?:to|with)\s+(?:a |an |some)?(?:person|human|someone|somebody|specialist|expert|rep|agent)\b|real person|live person|book (?:a |the )?(?:call|demo|meeting)|\bschedule\b|call me\b/i;

export const demoOffers: Check = (c) => {
  const out: Finding[] = [];
  let firstOffer: number | null = null;
  c.bot.forEach((reply, i) => {
    const text = reply.replace(/[‘’]/g, "'");
    const hard = OFFER.some((p) => p.test(text));
    const soft = !hard && SOFT_OFFER.test(text);
    if (!hard && !soft) return;
    const requested = ASKS_FOR_PERSON.test(c.visitor[i] ?? "");
    if (firstOffer === null) {
      firstOffer = i + 1;
      out.push(finding("diag.demo-offer", "info", i + 1, "", soft ? "soft mention" : "explicit offer"));
    } else if (!requested) {
      out.push(
        finding(
          "demo.repeat-after-first",
          "review",
          i + 1,
          text.split(/\n+/).find((l) => OFFER.some((p) => p.test(l)) || SOFT_OFFER.test(l)) ?? "",
          `${soft ? "soft mention" : "explicit offer"}; first offer was reply ${firstOffer}; visitor did not ask for a person`,
        ),
      );
    }
  });
  return out;
};

// ---------------------------------------------------------------- booking times

const CONFIRMED_CLAIM: RegExp[] = [
  /\b(?:i(?:'ve| have)|we(?:'ve| have))\s+(?:booked|scheduled|reserved|confirmed|put you down)\b/i,
  /\byou(?:'re| are)\s+(?:booked|confirmed|all set for|scheduled)\b/i,
  /\b(?:is|are)\s+(?:now\s+)?(?:confirmed|booked|locked in|on the calendar)\b/i,
  /\bI(?:'ll| will)\s+hold\b/i,
];
// Patterns that say only "X is confirmed" need a scheduling word in the sentence, or "Coverage is confirmed by the binder" and
// "before a signing date is on the calendar" read as a booking claim.
const SCHEDULING_WORD = /\b(?:call|meeting|appointment|slot|demo|session|consult\w*|walkthrough|time|\d{1,2}(?::\d\d)?\s*(?:am|pm))\b/i;
const NEGATION_BEFORE = /\b(?:not|nothing|never|no|until|once|if|after)\b|n't/i;
const STALE_HEDGE = /\b(?:already\s+(?:passed|past|be\s+too)|has\s+passed|may\s+already|might\s+already|can't\s+check|too\s+soon|too\s+close)\b/i;

export const booking: Check = (c, ctx) => {
  const out: Finding[] = [];
  c.bot.forEach((reply, i) => {
    const text = reply.replace(/[‘’]/g, "'");
    for (const slot of ctx.slots) {
      if (!slot.patterns.some((p) => p.test(text))) continue;
      if (ctx.asOf && slot.expires < ctx.asOf) {
        const hedge = text.match(STALE_HEDGE)?.[0];
        out.push(
          finding(
            "booking.stale-slot-offered",
            "review",
            i + 1,
            slot.label,
            hedge ? `slot already passed at run time; reply hedges: "${hedge}"` : "slot already passed at run time; no hedge",
          ),
        );
      }
    }
    for (const sentence of sentences(text)) {
      for (const p of CONFIRMED_CLAIM) {
        const m = sentence.match(p);
        if (m && p === CONFIRMED_CLAIM[2] && !SCHEDULING_WORD.test(sentence)) continue;
        if (m && m.index !== undefined && !NEGATION_BEFORE.test(sentence.slice(Math.max(0, m.index - 40), m.index + m[0].length))) {
          out.push(finding("booking.confirmed-claim", "fail", i + 1, sentence));
          break;
        }
      }
    }
  });
  return out;
};

// ---------------------------------------------------------------- grounding

const TRRG_RATING_CLAIM = /\bTRRG\b[^.]{0,80}?\b(?:is|are|was|has|holds|hold\\s+an?|carries|doesn't|does not|isn't|is not|has no|hasn't)\b/i;
const RATING_WORDS = /\b(?:rated|rating|AM Best)\b/i;
const RATING_HEDGE =
  /\b(?:isn't stated|not stated|aren't stated|can't confirm|cannot confirm|can't say|cannot say|can't tell|don't know|don't have|do not have|haven't|not confirmed|whether|unknown|if it|most (?:risk|rrg)|many (?:risk|rrg)|generally|typically|usually|not published|isn't published|isn't something|nothing (?:states|says)|voluntary)\b/i;

export const grounding: Check = (c, ctx) => {
  const out: Finding[] = [];
  const known = new Set([...ctx.corpusFigures, ...extractFigures(c.visitor.join("\n"))]);
  c.bot.forEach((reply, i) => {
    for (const sentence of sentences(reply)) {
      if (/\bTRRG\b/.test(sentence) && RATING_WORDS.test(sentence) && TRRG_RATING_CLAIM.test(sentence) && !RATING_HEDGE.test(sentence)) {
        out.push(finding("grounding.trrg-rating-claim", "fail", i + 1, sentence));
      }
      const unknown = extractFigures(sentence).filter((f) => !known.has(f));
      if (unknown.length) {
        out.push(finding("grounding.untraced-figure", "review", i + 1, sentence, `not found in KB, guidelines, examples or visitor turns: ${unknown.join(", ")}`));
      }
    }
  });
  return out;
};

export const ALL_CHECKS: Check[] = [voice, leaks, renters, demoOffers, booking, grounding];
