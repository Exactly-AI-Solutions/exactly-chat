/**
 * Deterministic Manifest v4.1 scorer for scripted_runner.py transcripts.
 * Scores only the bot replies a visitor saw. No model calls, no network.
 *
 *   npx tsx evals/score.ts --transcripts <dir> \
 *     [--identity client-config/corgi/spec/identity.json] \
 *     [--corpus a.md,b.md,c.md]   (default: Corgi guidelines, examples, live KB)
 *     [--as-of 2026-11-03T14:00:00-08:00]   (enables the stale-booking-slot check)
 *     [--json out.json] [--verbose]
 *
 * Severity: fail = a v4.1 fail-on-any pattern; review = a human or judge must
 * decide; info = diagnostic. Pattern hits are a starting point, never the verdict.
 */
import { writeFileSync } from "node:fs";
import { loadContext } from "./v41/context";
import { loadConversations } from "./v41/load";
import { corpusFingerprint, DEFAULT_CORPUS, DEFAULT_IDENTITY, parseArgs, scoreConversation, scorerFingerprint } from "./v41/run";

const args = parseArgs(process.argv.slice(2));
if (!args.transcripts) {
  console.error("Usage: npx tsx evals/score.ts --transcripts <dir> [--identity <file>] [--corpus a,b,c] [--as-of <iso>] [--json <file>] [--verbose]");
  process.exit(1);
}

const identityPath = args.identity ?? DEFAULT_IDENTITY;
const corpusPaths = args.corpus ? args.corpus.split(",") : DEFAULT_CORPUS;
const ctx = loadContext({ identityPath, corpusPaths, asOf: args["as-of"] });
const scored = loadConversations(args.transcripts).map((c) => scoreConversation(c, ctx));

const byCheck = new Map<string, { fail: number; review: number; info: number }>();
for (const s of scored) {
  for (const f of s.findings) {
    const row = byCheck.get(f.check) ?? { fail: 0, review: 0, info: 0 };
    row[f.severity]++;
    byCheck.set(f.check, row);
  }
}

for (const s of scored) {
  const actionable = s.findings.filter((f) => f.severity !== "info");
  console.log(`${s.conversation.id.padEnd(8)} ${s.verdict.padEnd(6)} ${actionable.length ? actionable.map((f) => `${f.check}@t${f.turn}`).join(", ") : ""}`);
  if (args.verbose) {
    for (const f of actionable) console.log(`    [${f.severity}] ${f.check} t${f.turn}: ${f.sentence.slice(0, 140)}${f.note ? `  (${f.note})` : ""}`);
  }
}

console.log(`\n${scored.length} conversations: ${scored.filter((s) => s.verdict === "FAIL").length} FAIL, ${scored.filter((s) => s.verdict === "REVIEW").length} REVIEW, ${scored.filter((s) => s.verdict === "CLEAN").length} CLEAN (no deterministic findings; not a v4.1 pass)`);
console.log(`scorer fingerprint ${scorerFingerprint(identityPath)}  corpus fingerprint ${corpusFingerprint(corpusPaths)}`);
console.log("\ncheck".padEnd(36) + "fail  review  info");
for (const [check, n] of [...byCheck].sort()) {
  console.log(check.padEnd(35) + String(n.fail).padStart(4) + String(n.review).padStart(8) + String(n.info).padStart(6));
}

if (args.json) {
  writeFileSync(args.json, JSON.stringify({ scorerFingerprint: scorerFingerprint(identityPath), corpusFingerprint: corpusFingerprint(corpusPaths), asOf: args["as-of"] ?? null, conversations: scored.map((s) => ({ id: s.conversation.id, verdict: s.verdict, findings: s.findings })) }, null, 1));
  console.log(`\nwrote ${args.json}`);
}
