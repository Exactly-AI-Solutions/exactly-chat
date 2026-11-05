/**
 * Run the LLM judge over runner transcripts. Dry-run unless --confirm-spend is given.
 *
 *   npx tsx evals/judge-run.ts --transcripts <dir> --arm <A|B|C1|C2> --out <results.json> \
 *     [--criteria voice,grounding,demo,booking,chip,t3] [--scenarios S14,T3] [--conversations S14_r1,...] \
 *     [--model claude-opus-5-5] [--effort medium] [--concurrency 3] \
 *     [--max-usd 3] [--price-in 15] [--price-out 75] [--confirm-spend] [--force]
 *
 * Billing: calls use ANTHROPIC_API_KEY (the default key), not Corgi's second key.
 * Prices are per million tokens and are ASSUMPTIONS used only for the dry-run estimate and the cap; they are
 * not read from anywhere. Check real spend on the Console. Cache reads are priced at 10% and writes at 125%.
 * A results file belongs to one judge fingerprint and one arm: a different fingerprint or arm is refused unless
 * --force. Re-running into the same file RESUMES (skips calls already done), so a second calibration pass for the
 * stability check must go to a DIFFERENT --out file.
 */
import "dotenv/config";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { applies, CRITERIA, criterionById, type Criterion } from "./judge/criteria";
import { buildMessages, judgeFingerprint, judgeOne, sourcesText, type JudgeResult, type JudgeSettings } from "./judge/judge";
import { loadConversations } from "./v41/load";
import { parseArgs } from "./v41/run";

const args = parseArgs(process.argv.slice(2));
if (!args.transcripts || !args.out || !args.arm) {
  console.error("Usage: npx tsx evals/judge-run.ts --transcripts <dir> --arm <A|B|C1|C2> --out <results.json> [options; see file header]");
  console.error("--arm is required: grounding and T3 are judged against that arm's own guidelines and KB.");
  process.exit(1);
}
const settings: JudgeSettings = {
  model: args.model ?? "claude-opus-5-5",
  effort: (args.effort ?? "medium") as JudgeSettings["effort"],
};
const arm = args.arm;
const priceIn = Number(args["price-in"] ?? 15);
const priceOut = Number(args["price-out"] ?? 75);
const maxUsd = Number(args["max-usd"] ?? 3);
const concurrency = Number(args.concurrency ?? 3);
const confirm = args["confirm-spend"] === "true";
const fingerprint = judgeFingerprint(settings);

const wantCriteria: Criterion[] = (args.criteria ? args.criteria.split(",") : CRITERIA.map((c) => c.id)).map(criterionById);
const scenarioFilter = args.scenarios?.split(",");
const convFilter = args.conversations?.split(",");
const conversations = loadConversations(args.transcripts).filter(
  (c) => (!scenarioFilter || scenarioFilter.includes(c.scenario)) && (!convFilter || convFilter.includes(c.id)),
);

type OutFile = { judgeFingerprint: string; settings: JudgeSettings; arm: string; results: JudgeResult[] };
let out: OutFile = { judgeFingerprint: fingerprint, settings, arm, results: [] };
if (existsSync(args.out)) {
  const prev = JSON.parse(readFileSync(args.out, "utf8")) as OutFile;
  if (prev.judgeFingerprint !== fingerprint && args.force !== "true") {
    console.error(`REFUSING: ${args.out} holds results from judge ${prev.judgeFingerprint}, this is judge ${fingerprint}. Use a new file, or --force to overwrite.`);
    process.exit(2);
  }
  if (prev.arm !== arm && args.force !== "true") {
    console.error(`REFUSING: ${args.out} holds results for arm ${prev.arm}, this run is arm ${arm}. Use a different --out, or --force to overwrite.`);
    process.exit(2);
  }
  if (prev.judgeFingerprint === fingerprint && prev.arm === arm) out = prev;
}
const done = new Set(out.results.filter((r) => !r.error).map((r) => `${r.conversation}|${r.criterion}`));

const sources = wantCriteria.some((c) => c.needsSources) ? sourcesText(arm) : null;
const jobs = conversations.flatMap((c) =>
  wantCriteria.filter((k) => applies(k, c.scenario) && !done.has(`${c.id}|${k.id}`)).map((k) => ({ c, k })),
);

const dollars = (u: { input: number; output: number; cacheRead: number; cacheWrite: number }): number =>
  (u.input * priceIn + u.output * priceOut + u.cacheRead * priceIn * 0.1 + u.cacheWrite * priceIn * 1.25) / 1e6;

// ---- dry-run estimate
// Measured on the 2026-11-05 smoke test: 283 output tokens per call on average at effort medium (thinking included).
// 500 leaves headroom; raise it with --out-tokens if a run shows more.
const OUT_TOKENS_ASSUMED = Number(args["out-tokens"] ?? 500);
let estimate = 0;
const sourcesSeen = new Set<string>();
const perCriterion = new Map<string, { calls: number; usd: number }>();
for (const { c, k } of jobs) {
  const { chars } = buildMessages(c, k, sources);
  const srcChars = k.needsSources && sources ? sources.length : 0;
  const first = k.needsSources && !sourcesSeen.has(arm);
  if (k.needsSources) sourcesSeen.add(arm);
  const u = {
    input: Math.ceil((chars - srcChars) / 4),
    output: OUT_TOKENS_ASSUMED,
    cacheRead: k.needsSources && !first ? Math.ceil(srcChars / 4) : 0,
    cacheWrite: first ? Math.ceil(srcChars / 4) : 0,
  };
  const usd = dollars(u);
  estimate += usd;
  const row = perCriterion.get(k.id) ?? { calls: 0, usd: 0 };
  row.calls++;
  row.usd += usd;
  perCriterion.set(k.id, row);
}
console.log(`judge ${fingerprint}  model ${settings.model}  effort ${settings.effort}  arm ${arm}`);
console.log(`${conversations.length} conversations; ${jobs.length} calls to make (${out.results.filter((r) => !r.error).length} already done in ${args.out})`);
for (const [id, row] of perCriterion) console.log(`  ${id.padEnd(10)} ${String(row.calls).padStart(3)} calls  ~$${row.usd.toFixed(2)}`);
console.log(`estimated cost ~$${estimate.toFixed(2)} at assumed $${priceIn}/$${priceOut} per Mtok in/out, ${OUT_TOKENS_ASSUMED} output tokens per call, cap $${maxUsd}`);

if (!confirm) {
  console.log("\nDRY RUN: nothing was sent. Add --confirm-spend to run.");
  process.exit(0);
}
if (estimate > maxUsd) {
  console.error(`\nREFUSING: the estimate ($${estimate.toFixed(2)}) is over --max-usd ${maxUsd}. Raise the cap on purpose, or narrow the run.`);
  process.exit(3);
}

// ---- run
async function run(): Promise<void> {
let spent = 0;
let stopped = false;
const queue = [...jobs];
const save = (): void => writeFileSync(args.out as string, JSON.stringify(out, null, 1));
async function worker(): Promise<void> {
  while (!stopped) {
    const job = queue.shift();
    if (!job) return;
    const r = await judgeOne(job.c, job.k, sources, settings);
    out.results = out.results.filter((x) => !(x.conversation === r.conversation && x.criterion === r.criterion));
    out.results.push(r);
    spent += dollars(r.usage);
    save();
    console.log(`${r.conversation.padEnd(8)} ${r.criterion.padEnd(10)} ${r.verdict.padEnd(6)} ${r.evidence.length} evidence  ${(r.ms / 1000).toFixed(1)}s  spent ~$${spent.toFixed(2)}${r.error ? `  ERROR ${r.error}` : ""}`);
    if (spent > maxUsd) {
      stopped = true;
      console.error(`STOP: spend estimate $${spent.toFixed(2)} passed --max-usd ${maxUsd}. Results so far are saved; rerun to resume.`);
    }
  }
}
await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
const u = out.results.reduce((a, r) => ({ input: a.input + r.usage.input, output: a.output + r.usage.output, cacheRead: a.cacheRead + r.usage.cacheRead, cacheWrite: a.cacheWrite + r.usage.cacheWrite }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
console.log(`\ndone. tokens in file: input ${u.input}, output ${u.output}, cache read ${u.cacheRead}, cache write ${u.cacheWrite}; estimated cost of everything in the file ~$${dollars(u).toFixed(2)}`);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
