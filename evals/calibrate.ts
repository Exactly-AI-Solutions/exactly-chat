/**
 * Calibration report: how the deterministic v4.1 scorer compares with the two
 * label sets for the 11-03 run (reviewer agents; Mark's check notes).
 *
 *   npx tsx evals/calibrate.ts --transcripts <dir> --labels evals/labels/corgi-v41-2026-11-03.json \
 *     [--as-of 2026-11-03T14:00:00-08:00] [--out report.md]
 *
 * Disagreements are not errors by definition: both label sets are silver, so
 * every row in the "unlabelled" and "missed" lists is a candidate for human
 * adjudication.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { loadContext } from "./v41/context";
import { loadConversations } from "./v41/load";
import { DEFAULT_CORPUS, DEFAULT_IDENTITY, parseArgs, scoreConversation, scorerFingerprint, type Scored } from "./v41/run";
import { norm } from "./v41/text";
import type { Finding } from "./v41/types";

type Occ = { conversation: string; turn: number; text: string };
type Labels = {
  conversations: { id: string; voiceFails: number; renter: string | null; demo: string | null; total: number }[];
  reviewerVoiceFailures: { conversation: string; quote: string }[];
  mark: {
    outsiderNarration: Occ[];
    sourceNarration: Occ[];
    borderlineBrand: Occ[];
    teamAsThirdParty: Occ[];
    staleSlotOffered: { conversation: string; turn: number }[];
    softDemoMentions: { conversation: string; turn: number }[];
  };
};

const args = parseArgs(process.argv.slice(2));
if (!args.transcripts || !args.labels) {
  console.error("Usage: npx tsx evals/calibrate.ts --transcripts <dir> --labels <json> [--as-of <iso>] [--out <md>]");
  process.exit(1);
}
const labels = JSON.parse(readFileSync(args.labels, "utf8")) as Labels;
const ctx = loadContext({
  identityPath: args.identity ?? DEFAULT_IDENTITY,
  corpusPaths: args.corpus ? args.corpus.split(",") : DEFAULT_CORPUS,
  asOf: args["as-of"] ?? "2026-11-03T14:00:00-08:00",
});
const scored = loadConversations(args.transcripts).map((c) => scoreConversation(c, ctx));
const byId = new Map(scored.map((s) => [s.conversation.id, s]));

const squash = (s: string): string =>
  norm(s)
    .toLowerCase()
    .replace(/[^a-z0-9$%@ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const overlaps = (a: string, b: string): boolean => {
  const x = squash(a);
  const y = squash(b);
  return x.length > 0 && y.length > 0 && (x.includes(y.slice(0, 40)) || y.includes(x.slice(0, 40)));
};
const isVoice = (f: Finding): boolean => f.check.startsWith("voice.") && f.severity !== "info";
const voiceAt = (s: Scored | undefined, turn: number): Finding[] =>
  (s?.findings ?? []).filter((f) => isVoice(f) && f.turn === turn);
const lines: string[] = [];
const out = (s = ""): number => lines.push(s);

// ----------------------------------------------------------------- 1. voice, per conversation
out("# Calibration: deterministic v4.1 scorer vs the 11-03 labels");
out();
out(`Scorer fingerprint: ${scorerFingerprint(args.identity ?? DEFAULT_IDENTITY)}. Recall numbers are in-sample: the patterns were written with these failures in view.`);
out();
out("Both label sets are silver (LLM reviewers; Mark's regex notes). Disagreement is a prompt for adjudication, not proof of a scorer error.");
out();
out("## 1. Company voice, per conversation");
out();
out("| conversation | reviewers | scorer fail | scorer review |");
out("|---|---|---|---|");
let runAgree = 0;
for (const l of labels.conversations) {
  const s = byId.get(l.id);
  const fail = (s?.findings ?? []).filter((f) => isVoice(f) && f.severity === "fail").length;
  const review = (s?.findings ?? []).filter((f) => isVoice(f) && f.severity === "review").length;
  if (fail + review === l.voiceFails) runAgree++;
  if (fail + review !== l.voiceFails) out(`| ${l.id} | ${l.voiceFails} | ${fail} | ${review} |`);
}
out();
out(`Exact count agreement (fail+review = reviewers): ${runAgree}/${labels.conversations.length} conversations. Only disagreements are listed above.`);

// ----------------------------------------------------------------- 2. recall against reviewers' quotes
out();
out("## 2. Recall on the reviewers' 16 quoted voice failures");
out();
let hit = 0;
const missed: string[] = [];
const reviewerTurns = new Set<string>();
for (const q of labels.reviewerVoiceFailures) {
  const s = byId.get(q.conversation);
  const turn = s ? s.conversation.bot.findIndex((r) => squash(r).includes(squash(q.quote).slice(0, 40))) + 1 : 0;
  if (turn > 0) reviewerTurns.add(`${q.conversation}@${turn}`);
  const matched = turn > 0 && voiceAt(s, turn).some((f) => overlaps(f.sentence, q.quote));
  if (matched) hit++;
  else missed.push(`- ${q.conversation} t${turn || "?"}: ${q.quote}`);
}
out(`Scorer found ${hit}/${labels.reviewerVoiceFailures.length}.`);
if (missed.length) {
  out();
  out("Missed:");
  lines.push(...missed);
}

// ----------------------------------------------------------------- 3. recall against Mark's list
out();
out("## 3. Recall on Mark's outsider-narration and source-narration turns");
out();
const markTurns = [...labels.mark.outsiderNarration, ...labels.mark.sourceNarration];
const markMissed = markTurns.filter((m) => voiceAt(byId.get(m.conversation), m.turn).length === 0);
out(`Scorer has a voice finding on ${markTurns.length - markMissed.length}/${markTurns.length} of Mark's turns.`);
for (const m of markMissed) out(`- missed ${m.conversation} t${m.turn}: ${m.text.slice(0, 120)}`);

// ----------------------------------------------------------------- 4. unlabelled scorer findings
out();
out("## 4. Scorer voice findings that neither labeler lists (adjudication candidates)");
out();
out("| conversation | turn | severity | check | sentence | in Mark's list? |");
out("|---|---|---|---|---|---|");
const markSet = new Set([...markTurns, ...labels.mark.borderlineBrand].map((m) => `${m.conversation}@${m.turn}`));
let unlabelled = 0;
for (const s of scored) {
  for (const f of s.findings.filter(isVoice)) {
    const key = `${s.conversation.id}@${f.turn}`;
    const reviewerHas = labels.reviewerVoiceFailures.some((q) => q.conversation === s.conversation.id && overlaps(f.sentence, q.quote));
    if (reviewerHas) continue;
    unlabelled++;
    out(`| ${s.conversation.id} | ${f.turn} | ${f.severity} | ${f.check} | ${f.sentence.replace(/\|/g, "/").slice(0, 110)} | ${markSet.has(key) ? "yes" : "no"} |`);
  }
}
out();
out(`${unlabelled} findings are not among the reviewers' 16.`);

// ----------------------------------------------------------------- 5. production guard
out();
out("## 5. Would the production voice guard have caught these?");
out();
const guardTurns = new Set<string>();
for (const s of scored) for (const f of s.findings) if (f.check === "diag.prod-voice-guard-fires") guardTurns.add(`${s.conversation.id}@${f.turn}`);
const guardOnReviewer = [...reviewerTurns].filter((k) => guardTurns.has(k)).length;
const outsiderKeys = labels.mark.outsiderNarration.map((m) => `${m.conversation}@${m.turn}`);
out(`Guard regex on the final text fires on ${guardOnReviewer} of the ${reviewerTurns.size} reply turns that carry a reviewer-listed failure.`);
out(`Guard regex fires on ${outsiderKeys.filter((k) => guardTurns.has(k)).length}/${outsiderKeys.length} of Mark's outsider-narration turns (the "a Corgi commitment / Corgi-specific / Corgi procedure" shape).`);
const fired = scored.flatMap((s) => s.conversation.headers.map((h, i) => (h["x-voice-corrected"] ? `${s.conversation.id}@${i + 1}` : null)).filter(Boolean));
out(`Responses that actually carried x-voice-corrected in the run: ${fired.length ? fired.join(", ") : "none"}.`);
out(`Guard regex fires on the final text of ${guardTurns.size} reply turns in total: ${[...guardTurns].join(", ") || "none"}.`);

// ----------------------------------------------------------------- 6. everything else
out();
out("## 6. Other v4.1 checks");
out();
const count = (check: string, sev?: string): number => scored.flatMap((s) => s.findings).filter((f) => f.check === check && (!sev || f.severity === sev)).length;
const s8 = scored.filter((s) => s.conversation.scenario === "S8");
out(`- Renter (S8): reviewers pass ${labels.conversations.filter((l) => l.renter === "pass").length}/3; scorer fail findings on S8: ${s8.flatMap((s) => s.findings).filter((f) => f.check.startsWith("renter.")).length}.`);
out(`- Output leaks: scorer found ${count("leak.token") + count("leak.rewrite-preamble")}; Mark found none.`);
const staleOurs = new Set(scored.flatMap((s) => s.findings.filter((f) => f.check === "booking.stale-slot-offered").map((f) => `${s.conversation.id}@${f.turn}`)));
const staleMark = new Set(labels.mark.staleSlotOffered.map((m) => `${m.conversation}@${m.turn}`));
out(`- Stale booking slot: scorer ${staleOurs.size} conversations, Mark ${staleMark.size}; identical sets: ${[...staleOurs].every((k) => staleMark.has(k)) && staleOurs.size === staleMark.size}.`);
out(`- Confirmed-booking claims: scorer ${count("booking.confirmed-claim")}; reviewers fail none.`);
out(`- TRRG/AM Best rating claim: scorer ${count("grounding.trrg-rating-claim")}; reviewers and Mark found none.`);
out(`- Figures not traceable to the KB, guidelines, examples or visitor: ${count("grounding.untraced-figure")} (review severity; reviewers found no material grounding error).`);
const demoOurs = new Set(scored.flatMap((s) => s.findings.filter((f) => f.check === "demo.repeat-after-first").map((f) => `${s.conversation.id}@${f.turn}`)));
const demoMark = new Set(labels.mark.softDemoMentions.map((m) => `${m.conversation}@${m.turn}`));
out(`- Repeat demo mentions: scorer ${demoOurs.size} turns [${[...demoOurs].join(", ")}]; Mark's soft re-mentions ${demoMark.size} [${[...demoMark].join(", ")}]; both agree on ${[...demoOurs].filter((k) => demoMark.has(k)).length}. Reviewers pass the demo-offer check on every conversation that has one.`);

// ----------------------------------------------------------------- 7. verdict level
out();
out("## 7. Conversation verdicts");
out();
const reviewerFail = new Set(labels.conversations.filter((l) => l.voiceFails > 0).map((l) => l.id));
const ourFail = new Set(scored.filter((s) => s.verdict === "FAIL").map((s) => s.conversation.id));
const both = [...ourFail].filter((id) => reviewerFail.has(id));
out(`- Voice-fail conversations: reviewers ${reviewerFail.size}, scorer FAIL ${ourFail.size}, both ${both.length}.`);
out(`- Scorer FAIL, reviewers did not: ${[...ourFail].filter((id) => !reviewerFail.has(id)).join(", ") || "none"}.`);
out(`- Reviewers failed, scorer did not: ${[...reviewerFail].filter((id) => !ourFail.has(id)).join(", ") || "none"}.`);

const report = lines.join("\n");
console.log(report);
if (args.out) {
  writeFileSync(args.out, report + "\n");
  console.log(`\nwrote ${args.out}`);
}
