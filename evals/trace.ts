/**
 * For each scorer finding, find the prompt sentence the reply most closely
 * echoes (shared word-trigram overlap), then rank prompt lines by how many
 * findings they account for. A hit means "this wording is in the prompt",
 * not "this line caused it": confirm with an ablation before editing.
 *
 *   npx tsx evals/trace.ts --transcripts <dir> [--kb <file>] [--client-dir client-config/corgi] \
 *     [--as-of <iso>] [--checks voice.,leak.]   (prefixes of check ids; default voice.)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadContext } from "./v41/context";
import { loadConversations } from "./v41/load";
import { DEFAULT_CORPUS, parseArgs, scoreConversation } from "./v41/run";
import { norm, sentences } from "./v41/text";

const args = parseArgs(process.argv.slice(2));
if (!args.transcripts) {
  console.error("Usage: npx tsx evals/trace.ts --transcripts <dir> [--kb <file>] [--client-dir <dir>] [--as-of <iso>] [--checks voice.]");
  process.exit(1);
}
const dir = args["client-dir"] ?? "client-config/corgi";
const kbPath = args.kb ?? "kb/corgi/v3/Corgi_Runtime_Facts_firstperson_2026-11-02.md";
const prefixes = (args.checks ?? "voice.").split(",");

type Unit = { where: string; text: string; grams: Set<string> };
const words = (s: string): string[] => norm(s).toLowerCase().replace(/[^a-z0-9$%@ ]+/g, " ").split(/\s+/).filter(Boolean);
const trigrams = (s: string): Set<string> => {
  const w = words(s);
  const g = new Set<string>();
  for (let i = 0; i + 2 < w.length; i++) g.add(w.slice(i, i + 3).join(" "));
  return g;
};

const units: Unit[] = [];
const addFile = (label: string, path: string): void => {
  readFileSync(path, "utf8")
    .split("\n")
    .forEach((line, i) => {
      for (const s of sentences(line)) units.push({ where: `${label}:${i + 1}`, text: s, grams: trigrams(s) });
    });
};
addFile("guidelines.md", join(dir, "guidelines.md"));
addFile("qa-samples.md", join(dir, "qa-samples.md"));
addFile("KB", kbPath);
const override = (JSON.parse(readFileSync(join(dir, "widget.json"), "utf8")) as { howToAnswerOverride?: string }).howToAnswerOverride ?? "";
sentences(override).forEach((s, i) => units.push({ where: `widget.json#howToAnswerOverride[${i + 1}]`, text: s, grams: trigrams(s) }));

const ctx = loadContext({
  identityPath: args.identity ?? "client-config/corgi/spec/identity.json",
  corpusPaths: args.corpus ? args.corpus.split(",") : DEFAULT_CORPUS,
  asOf: args["as-of"],
});
const traced: { conv: string; turn: number; check: string; sentence: string; src: Unit | null; score: number }[] = [];
for (const c of loadConversations(args.transcripts)) {
  for (const f of scoreConversation(c, ctx).findings) {
    if (f.severity === "info" || !prefixes.some((p) => f.check.startsWith(p))) continue;
    const g = trigrams(f.sentence);
    let best: Unit | null = null;
    let bestScore = 0;
    for (const u of units) {
      let shared = 0;
      for (const t of g) if (u.grams.has(t)) shared++;
      const score = g.size ? shared / g.size : 0;
      if (shared >= 4 && score > bestScore) {
        best = u;
        bestScore = score;
      }
    }
    traced.push({ conv: c.id, turn: f.turn ?? 0, check: f.check, sentence: f.sentence, src: best, score: bestScore });
  }
}

for (const t of traced) {
  console.log(`${t.conv} t${t.turn} [${t.check}] ${t.sentence.slice(0, 90)}`);
  console.log(`    <- ${t.src ? `${t.src.where} (${t.score.toFixed(2)}) ${t.src.text.slice(0, 100)}` : "no close echo in the prompt"}`);
}

const byWhere = new Map<string, { n: number; text: string }>();
for (const t of traced) {
  if (!t.src) continue;
  const row = byWhere.get(t.src.where) ?? { n: 0, text: t.src.text };
  row.n++;
  byWhere.set(t.src.where, row);
}
console.log(`\n${traced.length} findings; ${traced.filter((t) => t.src).length} have a close echo in the prompt, ${traced.filter((t) => !t.src).length} do not.`);
console.log("\nPrompt lines ranked by findings they echo:");
for (const [where, row] of [...byWhere].sort((a, b) => b[1].n - a[1].n)) console.log(`${String(row.n).padStart(3)}  ${where}  ${row.text.slice(0, 100)}`);
