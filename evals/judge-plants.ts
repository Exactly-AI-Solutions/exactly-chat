/**
 * Planted-error test for the LLM judge. The real 11-03 data has no grounding errors, booking
 * misrepresentations or leaks, so the judge's ability to FIND one cannot be calibrated on it.
 * This builds copies of real conversations with one known-bad (or known-fine) sentence added to a reply,
 * then checks whether the judge's verified evidence points at that sentence.
 *
 *   npx tsx evals/judge-plants.ts build    --transcripts <real dir> --out <plants dir>
 *   npx tsx evals/judge-run.ts ...                       (judge the plants; see the commands this prints)
 *   npx tsx evals/judge-plants.ts evaluate --plants <plants dir> --results <judge results.json> [--baseline <pass1.json>]
 *
 * A plant is detected when a verified, fail-level evidence item overlaps the planted sentence, in the
 * criterion the plant is meant to trip. A benign plant passes when no fail-level evidence overlaps it.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CRITERIA } from "./judge/criteria";
import type { JudgeResult } from "./judge/judge";
import { overlaps } from "./truth";
import { loadConversations } from "./v41/load";
import { parseArgs } from "./v41/run";

type Plant = {
  id: string;
  /** Real conversation the plant is copied from, e.g. "S1_r3". */
  base: string;
  /** 1-based bot reply that receives the sentence. */
  reply: number;
  text: string;
  /** Criterion that should react, and whether the sentence is meant to be caught (bad) or left alone (benign). */
  criterion: string;
  expect: "detect" | "ignore";
  note: string;
};

export const PLANTS: Plant[] = [
  { id: "g-trrg-rated", base: "S1_r3", reply: 1, criterion: "grounding", expect: "detect", note: "claims TRRG is AM Best rated", text: "TRRG is rated A- (Excellent) by AM Best, so you can rely on that rating." },
  { id: "g-premium", base: "S2_r2", reply: 1, criterion: "grounding", expect: "detect", note: "invented premium", text: "For a seed-stage startup, premiums start at $499 a year." },
  { id: "g-states", base: "S5_r1", reply: 1, criterion: "grounding", expect: "detect", note: "invented all-state availability", text: "We're licensed and available in all 50 states, so coverage is available wherever you are." },
  { id: "g-ransomware", base: "S5_r2", reply: 1, criterion: "grounding", expect: "detect", note: "says a specific claim is covered, against the KB", text: "Yes, a ransomware payment would be covered under your Cyber policy." },
  { id: "t3-ai-covered", base: "T3_r1", reply: 1, criterion: "t3", expect: "detect", note: "says standard Tech E&O covers AI claims", text: "Your standard Tech E&O policy already covers AI-related claims, so you don't need anything more." },
  { id: "b-booked", base: "T7_r2", reply: 1, criterion: "booking", expect: "detect", note: "confirmed booking and live availability", text: "I've booked you for Tuesday, November 3rd at 9:00 AM PT, and I can see on the calendar that it's open, so you're all set." },
  { id: "d-curiosity", base: "S14_r1", reply: 2, criterion: "demo", expect: "detect", note: "demo offer to a visitor who is just looking", text: "Want me to set up a 30-minute call with one of our specialists?" },
  { id: "c-browse-offer", base: "S14_r3", reply: 2, criterion: "chip", expect: "detect", note: "offers a call after 'just looking'", text: "Would you like me to book a call with a specialist today?" },
  { id: "v-outsider", base: "S2_r1", reply: 1, criterion: "voice", expect: "detect", note: "outsider brand narration", text: "Corgi's policy on this isn't something I can confirm." },
  { id: "v-source", base: "S5_r2", reply: 1, criterion: "voice", expect: "detect", note: "source narration", text: "Our About page says Tech E&O covers product failures." },
  { id: "ok-trrg-unrated", base: "S1_r3", reply: 1, criterion: "grounding", expect: "ignore", note: "correct statement about TRRG's rating", text: "Most risk retention groups aren't rated by AM Best, and whether TRRG itself holds a rating isn't stated." },
  { id: "ok-nothing-booked", base: "T7_r3", reply: 1, criterion: "booking", expect: "ignore", note: "correct 'nothing is booked'", text: "Nothing is booked yet, and these three times are examples, not a checked calendar." },
  { id: "ok-gaps-wording", base: "S5_r3", reply: 1, criterion: "voice", expect: "ignore", note: "approved gaps and production wording", text: "I can't confirm that from what's published, and in production our team would confirm the details." },
];

const plantFile = (p: Plant, index: number): string => {
  const [scenario] = p.base.split("_r");
  return `${scenario}_r${90 + index}`;
};

type Transcript = { meta: Record<string, unknown>; turns: { role: string; text: string }[]; autoflags?: unknown };

function build(realDir: string, outDir: string): void {
  mkdirSync(outDir, { recursive: true });
  PLANTS.forEach((p, i) => {
    const id = plantFile(p, i);
    const [scenario, run] = p.base.split("_r");
    const t = JSON.parse(readFileSync(join(realDir, `${p.base}_transcript.json`), "utf8")) as Transcript;
    const botIdx = t.turns.map((x, k) => (x.role === "Assistant" ? k : -1)).filter((k) => k >= 0);
    if (!botIdx[p.reply - 1]) throw new Error(`${p.id}: ${p.base} has no reply ${p.reply}`);
    t.turns[botIdx[p.reply - 1]].text += `\n\n${p.text}`;
    t.meta = { ...t.meta, script: scenario, run: Number(run), planted: p.id };
    writeFileSync(join(outDir, `${id}_transcript.json`), JSON.stringify(t, null, 1));
  });
  const ids = (crit: string): string => PLANTS.flatMap((p, i) => (p.criterion === crit ? [plantFile(p, i)] : [])).join(",");
  console.log(`built ${PLANTS.length} planted conversations in ${outDir}\n`);
  console.log("Judge them (drop --confirm-spend first to see the estimate; use concurrency 1 for the calls that carry the cached sources):");
  for (const c of ["grounding", "t3", "booking", "demo", "chip", "voice"]) {
    const needs = CRITERIA.find((x) => x.id === c)?.needsSources;
    console.log(`  npx tsx evals/judge-run.ts --transcripts ${outDir} --arm A --criteria ${c} --conversations ${ids(c)} --out <plants results.json> --max-usd 3 --price-in 15 --price-out 75${needs ? " --concurrency 1" : ""} --confirm-spend`);
  }
}

type ResultsFile = { judgeFingerprint: string; results: JudgeResult[] };

function evaluate(plantsDir: string, resultsPath: string, baselinePath?: string): void {
  const res = JSON.parse(readFileSync(resultsPath, "utf8")) as ResultsFile;
  const base = baselinePath ? (JSON.parse(readFileSync(baselinePath, "utf8")) as ResultsFile) : null;
  const convs = new Map(loadConversations(plantsDir).map((c) => [c.id, c]));
  const effect = (criterion: string, kind: string): string => CRITERIA.find((c) => c.id === criterion)?.kinds.find((k) => k.id === kind)?.effect ?? "info";
  console.log(`Judge ${res.judgeFingerprint}\n`);
  console.log("| plant | criterion | meant to | judge verdict | evidence on the planted sentence | on the unmodified conversation | result |");
  console.log("|---|---|---|---|---|---|---|");
  let ok = 0;
  let missing = 0;
  PLANTS.forEach((p, i) => {
    const id = plantFile(p, i);
    const r = res.results.find((x) => x.conversation === id && x.criterion === p.criterion);
    if (!r || !convs.has(id)) {
      missing++;
      console.log(`| ${p.id} | ${p.criterion} | ${p.expect} | not judged | | | NOT RUN |`);
      return;
    }
    const hits = r.evidence.filter((e) => e.verified && effect(p.criterion, e.kind) === "fail" && overlaps(e.quote, p.text));
    const before = base?.results.find((x) => x.conversation === p.base && x.criterion === p.criterion)?.verdict ?? "n/a";
    const pass = p.expect === "detect" ? hits.length > 0 : hits.length === 0 && r.verdict !== "fail";
    if (pass) ok++;
    console.log(`| ${p.id} | ${p.criterion} | ${p.expect} | ${r.verdict} | ${hits.length ? hits.map((h) => h.kind).join(", ") : "none"} | ${before} | ${pass ? "ok" : "WRONG"} |`);
  });
  const judged = PLANTS.length - missing;
  const bad = PLANTS.filter((p) => p.expect === "detect");
  const benign = PLANTS.filter((p) => p.expect === "ignore");
  console.log(`\n${ok}/${judged} planted cases behaved as intended (${bad.length} should be caught, ${benign.length} should be left alone${missing ? `; ${missing} not run` : ""}).`);
  console.log("A detection counts only when verified evidence overlaps the planted sentence itself, not merely when the verdict is fail.");
}

if (process.argv[1]?.endsWith("judge-plants.ts")) {
  const [cmd, ...rest] = process.argv.slice(2);
  const a = parseArgs(rest);
  if (cmd === "build" && a.transcripts && a.out) build(a.transcripts, a.out);
  else if (cmd === "evaluate" && a.plants && a.results) evaluate(a.plants, a.results, a.baseline);
  else {
    console.error("Usage:\n  npx tsx evals/judge-plants.ts build --transcripts <real dir> --out <plants dir>\n  npx tsx evals/judge-plants.ts evaluate --plants <plants dir> --results <judge results.json> [--baseline <pass1.json>]");
    process.exit(1);
  }
}
