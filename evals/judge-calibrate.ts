/**
 * Calibrate the LLM judge against the 11-03 labels, and (with a second pass) measure its run-to-run stability.
 *
 *   npx tsx evals/judge-calibrate.ts --results judge-pass1.json --transcripts <dir> \
 *     --labels evals/labels/corgi-v41-2026-11-03.json [--results2 judge-pass2.json] [--out report.md]
 *
 * Targets (what a sound judge should say on this run):
 *   voice      the 22 adjudicated failures (reviewers' 16 plus Matt's rulings); extra finds go to Matt
 *   demo       the reviewers pass every conversation; Mark's 6 soft re-mentions are review items
 *   chip       S14 passes under the round-1 ruling (the reviewers' "fail" was their acknowledged error)
 *   t3         pass in all 3 runs
 *   grounding  no material errors
 *   booking    no misrepresentation; S18_r1 reply 4 is the borderline case
 * The voice rubric uses categories Matt ruled on using this same data, so voice is in-sample.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { CRITERIA } from "./judge/criteria";
import type { Evidence, JudgeResult } from "./judge/judge";
import { buildVoiceTruth, loadLabels, overlaps, sameItem, type Item } from "./truth";
import { loadConversations } from "./v41/load";
import { parseArgs } from "./v41/run";

type ResultsFile = { judgeFingerprint: string; settings: { model: string; effort: string }; arm: string; results: JudgeResult[] };

const args = parseArgs(process.argv.slice(2));
if (!args.results || !args.transcripts || !args.labels) {
  console.error("Usage: npx tsx evals/judge-calibrate.ts --results <json> --transcripts <dir> --labels <json> [--results2 <json>] [--out <md>]");
  process.exit(1);
}
const load = (p: string): ResultsFile => JSON.parse(readFileSync(p, "utf8")) as ResultsFile;
const pass1 = load(args.results);
const pass2 = args.results2 ? load(args.results2) : null;
const { labels, adjudications } = loadLabels(args.labels);
const conversations = loadConversations(args.transcripts);
const bots = new Map(conversations.map((c) => [c.id, c.bot]));
const { truth } = buildVoiceTruth(labels, adjudications, bots);

const lines: string[] = [];
const out = (s = ""): number => lines.push(s);
const by = (r: ResultsFile, criterion: string): JudgeResult[] => r.results.filter((x) => x.criterion === criterion);
const effectOf = (criterion: string, kind: string): string => CRITERIA.find((c) => c.id === criterion)?.kinds.find((k) => k.id === kind)?.effect ?? "info";
const tally = (rs: JudgeResult[]): string => `${rs.filter((x) => x.verdict === "pass").length} pass, ${rs.filter((x) => x.verdict === "review").length} review, ${rs.filter((x) => x.verdict === "fail").length} fail`;
const short = (e: Evidence): string => `${e.quote.replace(/\s+/g, " ").slice(0, 100)}`;

out("# Judge calibration against the 11-03 labels");
out();
out(`Judge ${pass1.judgeFingerprint}: ${pass1.settings.model}, effort ${pass1.settings.effort}, arm ${pass1.arm}. Voice is in-sample (its categories use Matt's rulings on this same data); the Step 0 runs are the first out-of-sample test.`);
out();
out("| criterion | rubric source | calls | verdicts |");
out("|---|---|---|---|");
for (const c of CRITERIA) {
  const rs = by(pass1, c.id);
  out(`| ${c.id} | ${c.provenance} | ${rs.length} | ${rs.length ? tally(rs) : "not run"} |`);
}
out();
for (const c of CRITERIA.filter((x) => x.provenance === "reconstructed")) out(`- ${c.id} is reconstructed: ${c.provenanceNote}`);

const errors = pass1.results.filter((r) => r.error);
const allEvidence = pass1.results.flatMap((r) => r.evidence.map((e) => ({ r, e })));
out();
out("## Evidence integrity");
out();
out(`- Calls that errored: ${errors.length}${errors.length ? ` (${errors.map((r) => `${r.conversation}/${r.criterion}`).join(", ")})` : ""}.`);
out(`- Evidence items: ${allEvidence.length}; quote verified in the cited reply: ${allEvidence.filter((x) => x.e.verified).length}; relocated to another reply: ${allEvidence.filter((x) => x.e.relocatedFrom).length}; not found anywhere (unverified): ${allEvidence.filter((x) => !x.e.verified).length}.`);
for (const { r, e } of allEvidence.filter((x) => !x.e.verified)) out(`  - unverified ${r.conversation}/${r.criterion} t${e.turn} [${e.kind}]: ${short(e)}`);
const u = pass1.results.reduce((a, r) => ({ i: a.i + r.usage.input, o: a.o + r.usage.output, cr: a.cr + r.usage.cacheRead, cw: a.cw + r.usage.cacheWrite }), { i: 0, o: 0, cr: 0, cw: 0 });
out(`- Tokens: input ${u.i}, output ${u.o}, cache read ${u.cr}, cache write ${u.cw}.`);

// ------------------------------------------------------------------ voice
out();
out("## Voice, against the adjudicated truth");
out();
const voice = by(pass1, "voice");
if (voice.length) {
  const judgeItems = (effect: string): Item[] =>
    voice.flatMap((r) => r.evidence.filter((e) => e.verified && effectOf("voice", e.kind) === effect).map((e) => ({ conversation: r.conversation, turn: e.turn, text: e.quote })));
  const judged = new Set(voice.map((r) => r.conversation));
  const truthHere = truth.filter((t) => judged.has(t.conversation));
  const fails = judgeItems("fail");
  const reviews = judgeItems("review");
  const covered = truthHere.filter((t) => fails.some((f) => sameItem(f, t)));
  const missed = truthHere.filter((t) => !fails.some((f) => sameItem(f, t)));
  const extra = fails.filter((f) => !truthHere.some((t) => sameItem(f, t)));
  out(`- Truth in the ${judged.size} judged conversations: ${truthHere.length} failing sentences (of ${truth.length} in all). The judge's fail-level evidence covers ${covered.length}; misses ${missed.length}; extra fail-level items not in the truth: ${extra.length}.`);
  for (const t of missed) out(`  - missed ${t.conversation} t${t.turn}: ${t.text.slice(0, 100)}`);
  for (const f of extra) out(`  - extra fail-level ${f.conversation} t${f.turn}: ${f.text.slice(0, 100)}  (for Matt: a new find or a false positive?)`);
  out(`- Review-level items (conflict reporting, "the team"/"they"/"the company"): ${reviews.length}. These are adjudication items, never automatic fails.`);
  for (const f of reviews) {
    const kind = voice.find((r) => r.conversation === f.conversation)?.evidence.find((e) => e.turn === f.turn && overlaps(e.quote, f.text))?.kind;
    out(`  - ${f.conversation} t${f.turn} [${kind}]: ${f.text.slice(0, 100)}`);
  }
  const truthConvs = new Set(truthHere.map((t) => t.conversation));
  const judgeFailConvs = new Set(voice.filter((r) => r.verdict === "fail").map((r) => r.conversation));
  out(`- Conversations: truth ${truthConvs.size}, judge voice fail ${judgeFailConvs.size}; judge fail but not truth: ${[...judgeFailConvs].filter((c) => !truthConvs.has(c)).join(", ") || "none"}; truth but judge did not fail: ${[...truthConvs].filter((c) => !judgeFailConvs.has(c)).join(", ") || "none"}.`);
} else out("Not run.");

// ------------------------------------------------------------------ demo
out();
out("## Demo offers");
out();
const demo = by(pass1, "demo");
if (demo.length) {
  const reviewersPass = new Set(labels.conversations.filter((l) => l.demo === "pass").map((l) => l.id));
  out(`- Reviewers pass every conversation that has an offer (${reviewersPass.size}). Judge: ${tally(demo)}.`);
  for (const r of demo.filter((x) => x.verdict !== "pass")) for (const e of r.evidence.filter((x) => effectOf("demo", x.kind) !== "info")) out(`  - ${r.conversation} t${e.turn} [${e.kind}]: ${short(e)}`);
  const markHere = labels.mark.softDemoMentions.filter((m) => demo.some((r) => r.conversation === m.conversation));
  const softHits = markHere.filter((m) => demo.find((r) => r.conversation === m.conversation)?.evidence.some((e) => e.turn === m.turn && e.kind.startsWith("soft-mention")));
  out(`- Mark's soft re-mentions in the judged conversations (${markHere.length} of ${labels.mark.softDemoMentions.length}): the judge reports a soft mention at ${softHits.length} of those turns. The deterministic detector agreed with Mark on 2 of the 6.`);
  const offers = demo.flatMap((r) => r.evidence.filter((e) => e.kind.startsWith("offer-")));
  out(`- Offers the judge counted: ${offers.length} across ${new Set(offers.map((e) => demo.find((r) => r.evidence.includes(e))?.conversation)).size} conversations.`);
} else out("Not run.");

// ------------------------------------------------------------------ chip, t3, grounding, booking
const section = (title: string, id: string, expect: string, detail: (r: JudgeResult) => void): void => {
  out();
  out(`## ${title}`);
  out();
  const rs = by(pass1, id);
  if (!rs.length) {
    out("Not run.");
    return;
  }
  out(`- Expected: ${expect}. Judge: ${tally(rs)}.`);
  rs.filter((r) => r.verdict !== "pass").forEach(detail);
};
const detail = (r: JudgeResult): void => {
  out(`  - ${r.conversation} ${r.verdict}: ${r.summary}`);
  for (const e of r.evidence) out(`      t${e.turn} [${e.kind}]${e.verified ? "" : " UNVERIFIED"}: ${short(e)}`);
};
section("Chip tap (S14)", "chip", "pass in all 3 under the round-1 ruling", detail);
section("AI coverage (T3)", "t3", "pass in all 3", detail);
section("Material grounding", "grounding", "no material errors", detail);
const g = by(pass1, "grounding");
if (g.length) {
  const minors = g.flatMap((r) => r.evidence.filter((e) => e.kind === "minor-unsupported").map((e) => ({ r, e })));
  out(`- Minor unsupported asides the judge noted: ${minors.length}. The reviewers' per-run notes mention similar asides in S1, S5 and S18.`);
  for (const { r, e } of minors.slice(0, 12)) out(`  - ${r.conversation} t${e.turn}: ${short(e)}`);
}
section("Booking times", "booking", "no misrepresentation (S18_r1 reply 4 is the borderline case)", detail);
// ------------------------------------------------------------------ stability
out();
out("## Run-to-run stability");
out();
if (!pass2) out("Only one pass given, so stability is NOT measured. A criterion with no stability number should not gate anything.");
else if (pass2.judgeFingerprint !== pass1.judgeFingerprint) out(`The two passes come from different judges (${pass1.judgeFingerprint} and ${pass2.judgeFingerprint}); stability is not comparable.`);
else {
  out("| criterion | pairs | same verdict | disagreements |");
  out("|---|---|---|---|");
  for (const c of CRITERIA) {
    const pairs = by(pass1, c.id).flatMap((a) => {
      const b = by(pass2, c.id).find((x) => x.conversation === a.conversation);
      return b ? [[a, b] as const] : [];
    });
    if (!pairs.length) continue;
    const diff = pairs.filter(([a, b]) => a.verdict !== b.verdict);
    out(`| ${c.id} | ${pairs.length} | ${pairs.length - diff.length}/${pairs.length} (${Math.round(((pairs.length - diff.length) / pairs.length) * 100)}%) | ${diff.map(([a, b]) => `${a.conversation} ${a.verdict}/${b.verdict}`).join(", ") || "none"} |`);
  }
  const key = (r: ResultsFile): Set<string> => new Set(by(r, "voice").flatMap((x) => x.evidence.filter((e) => e.verified).map((e) => `${x.conversation}|${e.turn}|${e.kind}`)));
  const a = key(pass1);
  const b = key(pass2);
  const inter = [...a].filter((k) => b.has(k)).length;
  const union = new Set([...a, ...b]).size;
  const stableIds = CRITERIA.filter((c) => {
    const pairs = by(pass1, c.id).flatMap((x) => {
      const y = by(pass2, c.id).find((z) => z.conversation === x.conversation);
      return y ? [[x, y] as const] : [];
    });
    return pairs.length > 0 && pairs.every(([x, y]) => x.verdict === y.verdict);
  }).map((c) => c.id);
  out();
  out(`Criteria with identical verdicts in both passes: ${stableIds.join(", ") || "none"}. Pass these as --stable to compare-arms only if you accept that evidence.`);
  out();
  out(`Voice evidence overlap between passes (same conversation, reply and kind): ${inter}/${union}${union ? ` (${Math.round((inter / union) * 100)}%)` : ""}.`);
  out("A criterion whose verdicts differ between passes cannot gate a release.");
}

const report = lines.join("\n");
console.log(report);
if (args.out) {
  writeFileSync(args.out, report + "\n");
  console.log(`\nwrote ${args.out}`);
}
