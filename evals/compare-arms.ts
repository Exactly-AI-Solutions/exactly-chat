/**
 * Compare the Step 0 arms of one run and apply the decision rule from
 * docs/chatbot-spec-and-compiler-design.md section 3.
 *
 *   npx tsx evals/compare-arms.ts --runs <dir with one subfolder per arm> \
 *     [--baseline A] [--arms A,B,C1,C2] [--variants client-config/corgi-variants] [--as-of <iso>] [--out report.md] \
 *     [--judge <dir holding one judge-run results file per arm, named <arm>.json>] [--stable grounding,demo,chip]
 *
 * The judge never enters the decision rule, which was agreed on the deterministic voice counts. With --judge it
 * adds a regression guard only: an arm that fails S14, T3, grounding or demo offers where the baseline does not is a stop.
 * Each arm is scored against its own guidelines, examples and KB (<variants>/<arm>/), so a variant that
 * changes the facts is not judged against the wrong ones. Falls back to the live Corgi files.
 *
 * The thresholds were agreed by Matt on 2026-11-04, before any live run.
 * Voice counts are deterministic findings, not a v4.1 verdict: with 33
 * conversations per arm, a difference of a few findings is inside the noise.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { JudgeResult } from "./judge/judge";
import { join } from "node:path";
import { loadContext } from "./v41/context";
import { loadConversations } from "./v41/load";
import { corpusFingerprint, DEFAULT_CORPUS, DEFAULT_IDENTITY, parseArgs, scoreConversation, scorerFingerprint, type Scored } from "./v41/run";

const PROPOSED = { sufficient: 0.8, noEffect: 0.3 };

const args = parseArgs(process.argv.slice(2));
if (!args.runs) {
  console.error("Usage: npx tsx evals/compare-arms.ts --runs <dir> [--baseline A] [--arms A,B,C1,C2] [--as-of <iso>] [--out <md>]");
  process.exit(1);
}
const arms = (args.arms ?? "A,B,C1,C2").split(",");
const baseline = args.baseline ?? arms[0];
const identityPath = args.identity ?? DEFAULT_IDENTITY;
const variantsDir = args.variants ?? "client-config/corgi-variants";
function corpusFor(arm: string): string[] {
  const d = join(variantsDir, arm);
  return existsSync(join(d, "kb.md")) ? [join(d, "guidelines.md"), join(d, "qa-samples.md"), join(d, "kb.md")] : DEFAULT_CORPUS;
}
const ctxFor = (arm: string) => loadContext({ identityPath, corpusPaths: corpusFor(arm), asOf: args["as-of"] });

type Stats = {
  n: number;
  voiceFail: number;
  voiceReview: number;
  convsWithVoiceFail: number;
  perScenario: Map<string, number>;
  nonVoiceFail: Map<string, number>;
  reviewBy: Map<string, number>;
  words: number;
  replies: number;
  latency: number;
  voiceCorrected: number;
  overrun: number;
};

function statsFor(arm: string): Stats {
  const dir = join(args.runs as string, arm);
  if (!existsSync(dir)) throw new Error(`no transcripts for arm ${arm} in ${dir}`);
  const ctx = ctxFor(arm);
  const scored: Scored[] = loadConversations(dir).map((c) => scoreConversation(c, ctx));
  const s: Stats = { n: scored.length, voiceFail: 0, voiceReview: 0, convsWithVoiceFail: 0, perScenario: new Map(), nonVoiceFail: new Map(), reviewBy: new Map(), words: 0, replies: 0, latency: 0, voiceCorrected: 0, overrun: 0 };
  for (const sc of scored) {
    const c = sc.conversation;
    const vf = sc.findings.filter((f) => f.check.startsWith("voice.") && f.severity === "fail").length;
    s.voiceFail += vf;
    s.voiceReview += sc.findings.filter((f) => f.check.startsWith("voice.") && f.severity === "review").length;
    if (vf > 0) s.convsWithVoiceFail++;
    s.perScenario.set(c.scenario, (s.perScenario.get(c.scenario) ?? 0) + vf);
    for (const f of sc.findings) {
      if (!f.check.startsWith("voice.") && f.severity === "fail") s.nonVoiceFail.set(f.check, (s.nonVoiceFail.get(f.check) ?? 0) + 1);
      if (f.severity === "review" && !f.check.startsWith("voice.")) s.reviewBy.set(f.check, (s.reviewBy.get(f.check) ?? 0) + 1);
    }
    c.bot.forEach((r, i) => {
      s.words += r.trim().split(/\s+/).length;
      s.replies++;
      s.latency += c.latencySecs[i] ?? 0;
      if (c.headers[i]?.["x-voice-corrected"]) s.voiceCorrected++;
      if (c.headers[i]?.["x-response-tier-overrun"]) s.overrun++;
    });
  }
  return s;
}

const stats = new Map(arms.map((a) => [a, statsFor(a)]));
const base = stats.get(baseline);
if (!base) throw new Error(`baseline ${baseline} not among arms`);

const lines: string[] = [];
const out = (s = ""): number => lines.push(s);
const pct = (x: number): string => `${Math.round(x * 100)}%`;
// Per-conversation rates, so an arm with missing conversations is not rewarded for having fewer to fail.
const reduction = (a: Stats): number | null =>
  base.voiceFail > 0 && a.n > 0 ? 1 - a.voiceFail / a.n / (base.voiceFail / base.n) : null;

out(`# Step 0 comparison (baseline ${baseline})`);
out();
out(`Scorer fingerprint ${scorerFingerprint(identityPath)}. Deterministic findings only: not a v4.1 verdict.`);
out();
out(`Corpus fingerprints: ${arms.map((a) => `${a} ${corpusFingerprint(corpusFor(a))}`).join(", ")}.`);
out();
out("| arm | conversations | voice fail findings | vs baseline (per conversation) | conversations with a voice fail | voice review | words/reply | latency/reply | x-voice-corrected | overrun |");
out("|---|---|---|---|---|---|---|---|---|---|");
for (const a of arms) {
  const s = stats.get(a) as Stats;
  const r = reduction(s);
  out(`| ${a} | ${s.n} | ${s.voiceFail} | ${a === baseline ? "-" : r === null ? "n/a" : pct(r)} | ${s.convsWithVoiceFail} | ${s.voiceReview} | ${(s.words / s.replies).toFixed(0)} | ${(s.latency / s.replies).toFixed(1)}s | ${s.voiceCorrected} | ${s.overrun} |`);
}

const uneven = arms.filter((a) => (stats.get(a) as Stats).n !== base.n);
if (uneven.length) {
  out();
  out(`WARNING: arm(s) ${uneven.join(", ")} do not have ${base.n} conversations like the baseline (a run may have failed part-way). Reductions use per-conversation rates, but treat the comparison as unreliable until the arms match.`);
}

out();
out("## Voice fail findings by scenario");
out();
const scenarios = [...new Set([...stats.values()].flatMap((s) => [...s.perScenario.keys()]))].sort();
out(`| scenario | ${arms.join(" | ")} |`);
out(`|---|${arms.map(() => "---").join("|")}|`);
for (const sc of scenarios) out(`| ${sc} | ${arms.map((a) => (stats.get(a) as Stats).perScenario.get(sc) ?? 0).join(" | ")} |`);

// Paired reply length. The scripted visitor turns are replayed verbatim in every arm, so the same scenario and turn
// can be compared across arms without guessing how hard the question was. This is a description, never a target: it
// shows where an arm got shorter or longer, and a person decides whether the answer still had what it needed.
function pairedLengths(arm: string): Map<string, { sum: number; n: number }> {
  const m = new Map<string, { sum: number; n: number }>();
  for (const c of loadConversations(join(args.runs as string, arm))) {
    c.bot.forEach((r, i) => {
      const k = `${c.scenario}|${i + 1}`;
      const e = m.get(k) ?? { sum: 0, n: 0 };
      e.sum += r.trim().split(/\s+/).length;
      e.n++;
      m.set(k, e);
    });
  }
  return m;
}
const lengths = new Map(arms.map((a) => [a, pairedLengths(a)]));
const baseLen = lengths.get(baseline) as Map<string, { sum: number; n: number }>;
out();
out(`## Reply length, paired by scenario and turn (mean words over runs; baseline ${baseline})`);
out();
out(`| scenario | ${arms.join(" | ")} |`);
out(`|---|${arms.map(() => "---").join("|")}|`);
for (const sc of scenarios) {
  const cells = arms.map((a) => {
    const m = lengths.get(a) as Map<string, { sum: number; n: number }>;
    const turns = [...m.keys()].filter((k) => k.startsWith(`${sc}|`));
    const mean = turns.reduce((t, k) => t + (m.get(k) as { sum: number; n: number }).sum / (m.get(k) as { sum: number; n: number }).n, 0) / Math.max(turns.length, 1);
    return Math.round(mean);
  });
  out(`| ${sc} | ${cells.join(" | ")} |`);
}
out();
out("Turns where the arm's mean reply is at least 15% shorter or longer than the baseline's on the same turn:");
out();
for (const a of arms.filter((x) => x !== baseline)) {
  const m = lengths.get(a) as Map<string, { sum: number; n: number }>;
  let shorter = 0;
  let longer = 0;
  let same = 0;
  for (const [k, e] of m) {
    const b = baseLen.get(k);
    if (!b) continue;
    const ratio = e.sum / e.n / (b.sum / b.n);
    if (ratio <= 0.85) shorter++;
    else if (ratio >= 1.15) longer++;
    else same++;
  }
  out(`- ${a}: ${shorter} turns shorter, ${longer} longer, ${same} within 15% (of ${shorter + longer + same} paired turns).`);
}
out();
out("## Regression guard: non-voice failures (any is a stop)");
out();
let regressions = 0;
for (const a of arms) {
  const s = stats.get(a) as Stats;
  const parts = [...s.nonVoiceFail].map(([k, v]) => `${k} x${v}`);
  if (parts.length && a !== baseline) regressions++;
  out(`- ${a}: ${parts.length ? parts.join(", ") : "none"}`);
}
if (args.judge) {
  type JudgeFile = { judgeFingerprint: string; arm: string; results: JudgeResult[] };
  const files = new Map<string, JudgeFile>();
  for (const a of arms) {
    const f = join(args.judge, `${a}.json`);
    if (existsSync(f)) files.set(a, JSON.parse(readFileSync(f, "utf8")) as JudgeFile);
  }
  // Guard rules follow Manifest v4.1: grounding fails on any single occurrence; demo offers and S14 pass a
  // scenario on 2 of 3 runs; T3 is "watched, not a gate". Voice and booking are shown for information only.
  const RULES: { criterion: string; rule: "any" | "scenario" | "watched" | "info" }[] = [
    { criterion: "grounding", rule: "any" },
    { criterion: "demo", rule: "scenario" },
    { criterion: "chip", rule: "scenario" },
    { criterion: "t3", rule: "watched" },
    { criterion: "booking", rule: "info" },
    { criterion: "voice", rule: "info" },
  ];
  // A criterion only gates once its run-to-run stability has been measured (judge-calibrate, two passes).
  const stable = new Set((args.stable ?? "").split(",").filter(Boolean));
  const scenarioOf = (id: string): string => id.replace(/_r\d+$/, "");
  const results = (arm: string, criterion: string): JudgeResult[] => (files.get(arm)?.results ?? []).filter((r) => r.criterion === criterion);
  const failingUnits = (arm: string, criterion: string, rule: string): number => {
    const rs = results(arm, criterion);
    if (rule === "scenario") {
      const byScenario = new Map<string, number>();
      for (const r of rs) if (r.verdict === "fail") byScenario.set(scenarioOf(r.conversation), (byScenario.get(scenarioOf(r.conversation)) ?? 0) + 1);
      return [...byScenario.values()].filter((n) => n >= 2).length;
    }
    return rs.filter((r) => r.verdict === "fail").length;
  };
  const unit = (rule: string): string => (rule === "scenario" ? "scenarios failing (2 of 3 runs)" : "conversations failing");
  const key = (r: JudgeResult): string => `${r.conversation}|${r.criterion}`;

  out();
  out("## Judge regression guard");
  out();
  const problems: string[] = [];
  const base = files.get(baseline);
  if (!base) problems.push(`no judge results for the baseline ${baseline}`);
  const fingerprints = new Set([...files.values()].map((f) => f.judgeFingerprint));
  if (fingerprints.size > 1) problems.push(`the arms were judged by different judges (${[...fingerprints].join(", ")})`);
  for (const a of arms) {
    const f = files.get(a);
    if (!f) {
      problems.push(`no judge results for arm ${a}`);
      continue;
    }
    if (f.arm !== a) problems.push(`${a}.json was judged as arm ${f.arm}, so its grounding was checked against the wrong KB`);
    const errored = f.results.filter((r) => r.error);
    if (errored.length) problems.push(`arm ${a} has ${errored.length} errored judge call(s): ${errored.slice(0, 3).map(key).join(", ")}`);
    if (base && a !== baseline) {
      const have = new Set(f.results.map(key));
      const missing = base.results.map(key).filter((k) => !have.has(k));
      if (missing.length) problems.push(`arm ${a} is missing ${missing.length} judge result(s) the baseline has, e.g. ${missing.slice(0, 3).join(", ")}`);
    }
  }
  if (problems.length) {
    out("INCOMPLETE (this is a stop, not a pass: a missing or errored judge call can hide a failure):");
    for (const p of problems) out(`- ${p}`);
    out();
  }
  out(`| criterion | rule | ${arms.join(" | ")} |`);
  out(`|---|---|${arms.map(() => "---").join("|")}|`);
  for (const { criterion, rule } of RULES) {
    const status = rule === "info" ? "information" : rule === "watched" ? "watched, not a gate" : stable.has(criterion) ? "gates" : "advisory: stability not measured";
    out(`| ${criterion} | ${status} | ${arms.map((a) => (files.has(a) ? `${failingUnits(a, criterion, rule)} ${unit(rule)}, ${results(a, criterion).filter((r) => r.verdict === "review").length} review` : "no results")).join(" | ")} |`);
  }
  out();
  const worse = (a: string, rule: string, criterion: string): boolean => failingUnits(a, criterion, rule) > failingUnits(baseline, criterion, rule);
  const regress = arms.filter((a) => a !== baseline && files.has(a)).flatMap((a) =>
    RULES.filter((r) => (r.rule === "any" || r.rule === "scenario") && worse(a, r.rule, r.criterion)).map((r) => ({ arm: a, criterion: r.criterion })),
  );
  const gating = regress.filter((r) => stable.has(r.criterion));
  const advisory = regress.filter((r) => !stable.has(r.criterion));
  if (problems.length) out("STOP: the judge results are incomplete (see above).");
  if (gating.length) out(`STOP: ${gating.map((r) => `${r.arm} on ${r.criterion}`).join(", ")} fail where the baseline does not. Resolve before trusting the voice numbers.`);
  if (advisory.length) out(`ADVISORY (stability not measured, so this does not stop the run): ${advisory.map((r) => `${r.arm} on ${r.criterion}`).join(", ")} fail where the baseline does not. Read the evidence before trusting the voice numbers.`);
  if (!problems.length && !gating.length && !advisory.length) out("No guarded judge criterion fails in any variant where the baseline passes.");
  out("The judge's voice verdicts are information only; the decision rule uses the deterministic counts above.");
}

out();
out("## Review items by arm (a person or judge decides)");
out();
for (const a of arms) out(`- ${a}: ${[...(stats.get(a) as Stats).reviewBy].map(([k, v]) => `${k} x${v}`).join(", ") || "none"}`);

out();
out("## Decision rule (proposed thresholds)");
out();
const red = (id: string): number | null => (stats.has(id) ? reduction(stats.get(id) as Stats) : null);
const b = red("B");
const c1 = red("C1");
const c2 = red("C2");
const bestC = [c1, c2].filter((x): x is number => x !== null).sort((x, y) => y - x)[0] ?? null;
const tied = (c1 ?? -1) === (c2 ?? -1);
const winner = tied ? "C1 and C2 are tied" : (c1 ?? -1) > (c2 ?? -1) ? "C1 (first-person KB) has fewer failures" : "C2 (reference KB) has fewer failures";
if (base.voiceFail === 0) {
  out("Baseline has no voice failures, so there is nothing to reduce. Check that the baseline arm really is the control.");
} else if (b !== null && b >= PROPOSED.sufficient) {
  out(`B cut voice failures by ${pct(b)} (threshold ${pct(PROPOSED.sufficient)}): prompt text was the cause. Do the static checks and skip the KB rebuild for launch.`);
} else if (bestC !== null && bestC >= PROPOSED.sufficient) {
  out(`B cut ${b === null ? "n/a" : pct(b)}, and the better KB cell cut ${pct(bestC)}: the KB's register matters. ${winner}.`);
} else if ([b, c1, c2].every((x) => x === null || x < PROPOSED.noEffect)) {
  out(`No variant cut voice failures by ${pct(PROPOSED.noEffect)}: the cause is elsewhere. Stop, and trace failures to individual facts before building anything.`);
} else {
  out("Partial effect: neither threshold is met. Read the per-scenario table and the findings before deciding.");
}
// Arms added after the pre-registered rule (for example D, B plus Matt's system prompt). They are reported, not decided on.
const later = arms.filter((a) => !["A", "B", "C1", "C2"].includes(a));
if (later.length) {
  out("\n## Later arms (outside the pre-registered rule)");
  const rate = (st: Stats): number => st.voiceFail / Math.max(st.n, 1);
  const bs = stats.get("B");
  for (const a of later) {
    const st = stats.get(a) as Stats;
    const vsBase = reduction(st);
    const vsB = bs && rate(bs) > 0 ? 1 - rate(st) / rate(bs) : null;
    out(`- ${a}: ${st.voiceFail} voice fail findings in ${st.convsWithVoiceFail} of ${st.n} conversations; ${vsBase === null ? "n/a" : pct(vsBase)} fewer than ${baseline} per conversation${vsB === null ? "" : `, ${pct(vsB)} ${vsB >= 0 ? "fewer" : "more"} than B`}.`);
  }
}
if (regressions) out(`\nWARNING: ${regressions} variant arm(s) have non-voice failures the baseline does not. Resolve these before trusting the voice numbers.`);

const report = lines.join("\n");
console.log(report);
if (args.out) {
  writeFileSync(args.out, report + "\n");
  console.log(`\nwrote ${args.out}`);
}
