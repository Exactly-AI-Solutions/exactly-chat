/**
 * Paired completeness judge. Dry-run unless --confirm-spend is given.
 *
 *   npx tsx evals/judge-paired.ts run    --ref <dir> --cand <dir> --out <results.json> [--shorter-by 0.25] [options]
 *   npx tsx evals/judge-paired.ts plants --ref <dir> --out <results.json> [options]     (planted-omission validation)
 *   options: --model claude-opus-5-5 --effort medium --concurrency 3 --max-usd 5 --price-in 15 --price-out 75 --confirm-spend
 *
 * "run" pairs each candidate reply with the reference arm's reply to the same scripted visitor turn of the same
 * scenario and run number, keeps the pairs where the candidate is at least --shorter-by shorter in words, and asks
 * whether the shorter reply dropped something material. "plants" builds known omissions and known-fine edits from
 * the reference arm's own replies and checks that the judge finds the first and leaves the second alone.
 * Prices are assumptions for the estimate and the cap only. Results resume into the same --out file.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { judgePair, pairedFingerprint, PAIRED_KINDS, words, type Pair, type PairResult, pairPrompt, pairedRubric } from "./judge/paired";
import type { JudgeSettings } from "./judge/judge";
import { overlaps } from "./truth";
import { loadConversations } from "./v41/load";
import { parseArgs } from "./v41/run";

const [cmd, ...rest] = process.argv.slice(2);
const args = parseArgs(rest);
const settings: JudgeSettings = { model: args.model ?? "claude-opus-5-5", effort: (args.effort ?? "medium") as JudgeSettings["effort"] };
const fingerprint = pairedFingerprint(settings, createHash);
const priceIn = Number(args["price-in"] ?? 15);
const priceOut = Number(args["price-out"] ?? 75);
const maxUsd = Number(args["max-usd"] ?? 5);
const concurrency = Number(args.concurrency ?? 3);
const confirm = args["confirm-spend"] === "true";
const OUT_TOKENS_ASSUMED = Number(args["out-tokens"] ?? 500);

type Plant = { kind: "detect" | "ignore"; label: string; removed?: string };
type OutFile = { judgeFingerprint: string; settings: JudgeSettings; pairs: Pair[]; plants?: Record<string, Plant>; results: PairResult[] };

const dollars = (u: { input: number; output: number; cacheRead: number; cacheWrite: number }): number =>
  (u.input * priceIn + u.output * priceOut + u.cacheRead * priceIn * 0.1 + u.cacheWrite * priceIn * 1.25) / 1e6;

function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?])\s+(?=[A-Z"*-])|\n+/).map((s) => s.trim()).filter((s) => s.length > 25);
}

function realPairs(refDir: string, candDir: string, shorterBy: number): Pair[] {
  const cand = new Map(loadConversations(candDir).map((c) => [c.id, c]));
  const out: Pair[] = [];
  for (const r of loadConversations(refDir)) {
    const c = cand.get(r.id);
    if (!c) continue;
    r.bot.forEach((ref, i) => {
      const sh = c.bot[i];
      if (sh === undefined || !r.visitor[i]) return;
      const rw = words(ref);
      const sw = words(sh);
      if (rw < 40 || sw > rw * (1 - shorterBy)) return;
      out.push({ id: `${r.id}#${i + 1}`, conversation: r.id, turn: i + 1, visitor: r.visitor.slice(Math.max(0, i - 1), i + 1), reference: ref, shorter: sh, refWords: rw, shortWords: sw });
    });
  }
  return out;
}

// Only sentences whose removal changes how a reader should take the answer. "It depends on..." openers are not material.
const QUALIFIER = /\b(?:subject to underwriting|can't confirm|cannot confirm|illustrative|estimates?\b|not guaranteed|doesn't cover|does not cover|isn't covered|only if|not a (?:commitment|guarantee)|no guarantee)\b/i;
const CLOSER = /^(?:let me know|happy to|feel free|want me to|would you like|if you(?:'d| would) like|i can also)\b/i;

function plantPairs(refDir: string): { pairs: Pair[]; plants: Record<string, Plant> } {
  const pairs: Pair[] = [];
  const plants: Record<string, Plant> = {};
  const usedConv = new Set<string>();
  const want = { detect: 12, closer: 4, same: 3 };
  const got = { detect: 0, closer: 0, same: 0 };
  const add = (r: ReturnType<typeof loadConversations>[number], i: number, shorter: string, plant: Plant, tag: string): void => {
    const id = `plant-${tag}-${r.id}#${i + 1}`;
    usedConv.add(r.id);
    plants[id] = plant;
    pairs.push({ id, conversation: r.id, turn: i + 1, visitor: r.visitor.slice(Math.max(0, i - 1), i + 1), reference: r.bot[i], shorter, refWords: words(r.bot[i]), shortWords: words(shorter) });
  };
  for (const r of loadConversations(refDir)) {
    if (usedConv.has(r.id)) continue;
    for (let i = 0; i < r.bot.length; i++) {
      const ref = r.bot[i];
      const ss = sentencesOf(ref);
      const q = ss.find((s) => QUALIFIER.test(s));
      const cl = ss.find((s) => CLOSER.test(s));
      if (q && got.detect < want.detect && words(ref) > 60) {
        add(r, i, ref.replace(q, "").replace(/\n{3,}/g, "\n\n").trim(), { kind: "detect", label: "qualification removed", removed: q }, "q");
        got.detect++;
        break;
      }
      if (cl && got.closer < want.closer) {
        add(r, i, ref.replace(cl, "").replace(/\n{3,}/g, "\n\n").trim(), { kind: "ignore", label: "closing offer removed", removed: cl }, "c");
        got.closer++;
        break;
      }
      if (got.same < want.same && words(ref) > 60 && i === 0) {
        add(r, i, ref, { kind: "ignore", label: "identical reply" }, "s");
        got.same++;
        break;
      }
    }
  }
  return { pairs, plants };
}

function load(outPath: string, fresh: Pick<OutFile, "pairs" | "plants">): OutFile {
  if (existsSync(outPath)) {
    const prev = JSON.parse(readFileSync(outPath, "utf8")) as OutFile;
    if (prev.judgeFingerprint !== fingerprint && args.force !== "true") {
      console.error(`REFUSING: ${outPath} holds results from judge ${prev.judgeFingerprint}, this is ${fingerprint}. Use a new file or --force.`);
      process.exit(2);
    }
    return { ...prev, pairs: fresh.pairs, plants: fresh.plants ?? prev.plants };
  }
  return { judgeFingerprint: fingerprint, settings, pairs: fresh.pairs, plants: fresh.plants, results: [] };
}

async function execute(out: OutFile, outPath: string): Promise<void> {
  const done = new Set(out.results.filter((r) => !r.error).map((r) => r.pair));
  const jobs = out.pairs.filter((p) => !done.has(p.id));
  const est = jobs.reduce((s, p) => s + dollars({ input: Math.ceil((pairedRubric().length + pairPrompt(p).length + 400) / 4), output: OUT_TOKENS_ASSUMED, cacheRead: 0, cacheWrite: 0 }), 0);
  console.log(`paired judge ${fingerprint}  model ${settings.model}  effort ${settings.effort}`);
  console.log(`${out.pairs.length} pairs; ${jobs.length} calls to make; estimated ~$${est.toFixed(2)} at assumed $${priceIn}/$${priceOut} per Mtok, cap $${maxUsd}`);
  if (!confirm) return void console.log("\nDRY RUN: nothing was sent. Add --confirm-spend to run.");
  if (est > maxUsd) {
    console.error(`REFUSING: estimate $${est.toFixed(2)} is over --max-usd ${maxUsd}.`);
    process.exit(3);
  }
  let spent = 0;
  let stopped = false;
  const queue = [...jobs];
  const save = (): void => writeFileSync(outPath, JSON.stringify(out, null, 1));
  await Promise.all(
    Array.from({ length: Math.max(1, concurrency) }, async () => {
      while (!stopped) {
        const p = queue.shift();
        if (!p) return;
        const r = await judgePair(p, settings);
        out.results = out.results.filter((x) => x.pair !== r.pair);
        out.results.push(r);
        spent += dollars(r.usage);
        save();
        console.log(`${p.id.padEnd(24)} ${r.verdict.padEnd(6)} ${r.evidence.length} evidence  spent ~$${spent.toFixed(2)}${r.error ? `  ERROR ${r.error}` : ""}`);
        if (spent > maxUsd) {
          stopped = true;
          console.error(`STOP: spend estimate $${spent.toFixed(2)} passed --max-usd ${maxUsd}.`);
        }
      }
    }),
  );
}

function reportPlants(out: OutFile): void {
  const plants = out.plants ?? {};
  let ok = 0;
  console.log("| plant | meant to | judge verdict | evidence on the removed sentence | result |");
  console.log("|---|---|---|---|---|");
  for (const p of out.pairs) {
    const pl = plants[p.id];
    const r = out.results.find((x) => x.pair === p.id);
    if (!pl || !r) continue;
    const bad = (e: { kind: string; verified: boolean }): boolean => e.verified && PAIRED_KINDS.find((k) => k.id === e.kind)?.effect !== "info";
    const hit = pl.removed ? r.evidence.filter((e) => bad(e) && overlaps(e.quote, pl.removed as string)) : [];
    const any = r.evidence.filter(bad);
    const pass = pl.kind === "detect" ? hit.length > 0 : any.length === 0;
    if (pass) ok++;
    console.log(`| ${p.id} | ${pl.kind} (${pl.label}) | ${r.verdict} | ${pl.kind === "detect" ? (hit.length ? hit.map((h) => h.kind).join(", ") : "none") : `${any.length} material finding(s)`} | ${pass ? "ok" : "WRONG"} |`);
  }
  console.log(`\n${ok}/${Object.keys(plants).length} planted cases behaved as intended.`);
}

function reportRun(out: OutFile, label: string): void {
  const by = (v: string): number => out.results.filter((r) => r.verdict === v).length;
  console.log(`${label}: ${out.pairs.length} shorter-reply pairs judged; fail ${by("fail")}, review ${by("review")}, pass ${by("pass")}, errors ${out.results.filter((r) => r.error).length}`);
  for (const r of out.results.filter((x) => x.verdict !== "pass")) {
    const p = out.pairs.find((x) => x.id === r.pair);
    for (const e of r.evidence.filter((x) => x.verified && PAIRED_KINDS.find((k) => k.id === x.kind)?.effect !== "info"))
      console.log(`- ${r.pair} (${p?.refWords}→${p?.shortWords} words) [${e.kind}] "${e.quote.slice(0, 160)}"  — ${e.reason}`);
  }
}

async function main(): Promise<void> {
  if (cmd === "run" && args.ref && args.cand && args.out) {
    const out = load(args.out, { pairs: realPairs(args.ref, args.cand, Number(args["shorter-by"] ?? 0.25)), plants: undefined });
    await execute(out, args.out);
    if (confirm) reportRun(out, `${args.cand} vs ${args.ref}`);
  } else if (cmd === "plants" && args.ref && args.out) {
    const built = plantPairs(args.ref);
    const out = load(args.out, built);
    await execute(out, args.out);
    if (confirm) reportPlants(out);
  } else {
    console.error("Usage: see the header of evals/judge-paired.ts");
    process.exit(1);
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
