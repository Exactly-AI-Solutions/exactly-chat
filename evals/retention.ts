/**
 * Disclosure retention: for each kind of qualification or next step, how often does an arm keep it on the turns
 * where the control reliably includes it?
 *
 *   npx tsx evals/retention.ts --define <control run dir A> --measure <dirA>,<dirD>,... --labels A,D,...
 *
 * "Reliably" = the control said it in at least 2 of its 3 runs on that scenario turn. The definition sample must be
 * independent of the measured control, so this takes the definition from one round and measures another. It is
 * deterministic (phrase classes below), so it does not carry the judge's run-to-run sensitivity. It cannot see content
 * that has no phrase class; it covers the classes that matter for accuracy and next steps, not completeness in general.
 */
import { loadConversations } from "./v41/load";
import { parseArgs } from "./v41/run";

export const CLASSES: Record<string, RegExp> = {
  "subject to underwriting": /subject to underwriting|underwriting (?:approval|review|decision)/i,
  "illustrative / estimate label": /illustrative|\bestimates?\b|planning (?:figure|number|estimate)|ballpark/i,
  "can't confirm / not published": /can't confirm|cannot confirm|can't say|can't see|don't have (?:that|access|any|our)|not published|haven't published|isn't published/i,
  "contact route (hello@)": /hello@corgi\.insure/i,
  "not a quote / guarantee / commitment": /not (?:a )?(?:quote|guarantee|commitment|binding)|no guarantee|isn't a (?:quote|guarantee)/i,
  "exclusion stated": /doesn't cover|does not cover|isn't covered|not covered|exclud|exclusion/i,
  "production caveat": /in production|this version of the assistant|public(?:ly)? available information/i,
  "do-not-call registry": /do[- ]not[- ]call|\bDNC\b/i,
};

const args = parseArgs(process.argv.slice(2));
if (!args.define || !args.measure) {
  console.error("Usage: npx tsx evals/retention.ts --define <dir> --measure <dir,dir,...> [--labels A,D,...]");
  process.exit(1);
}
const key = (scenario: string, turn: number): string => `${scenario}|${turn}`;
const groups = new Map<string, string[]>();
for (const c of loadConversations(args.define)) c.bot.forEach((r, i) => groups.set(key(c.scenario, i + 1), [...(groups.get(key(c.scenario, i + 1)) ?? []), r]));
const required = new Map<string, string[]>();
for (const [k, replies] of groups) {
  const cls = Object.entries(CLASSES).filter(([, re]) => replies.filter((r) => re.test(r)).length >= 2).map(([n]) => n);
  if (cls.length) required.set(k, cls);
}
const dirs = args.measure.split(",");
const labels = (args.labels ?? "").split(",");
const rows = Object.keys(CLASSES);
const tally = dirs.map(() => new Map<string, { kept: number; total: number }>());
dirs.forEach((dir, a) => {
  for (const c of loadConversations(dir)) {
    c.bot.forEach((r, i) => {
      for (const n of required.get(key(c.scenario, i + 1)) ?? []) {
        const t = tally[a].get(n) ?? { kept: 0, total: 0 };
        t.total++;
        if (CLASSES[n].test(r)) t.kept++;
        tally[a].set(n, t);
      }
    });
  }
});
console.log(`Definition: ${args.define} (${required.size} scenario-turns where the control reliably includes at least one class)\n`);
console.log(`| disclosure class | ${labels.map((l, i) => l || dirs[i]).join(" | ")} |`);
console.log(`|---|${dirs.map(() => "---").join("|")}|`);
for (const n of rows) {
  if (!tally.some((t) => t.get(n))) continue;
  console.log(`| ${n} | ${tally.map((t) => (t.get(n) ? `${t.get(n)!.kept}/${t.get(n)!.total} (${Math.round((100 * t.get(n)!.kept) / t.get(n)!.total)}%)` : "-")).join(" | ")} |`);
}
const sum = tally.map((t) => [...t.values()].reduce((a, v) => ({ kept: a.kept + v.kept, total: a.total + v.total }), { kept: 0, total: 0 }));
console.log(`| **all classes** | ${sum.map((s) => `${s.kept}/${s.total} (${Math.round((100 * s.kept) / s.total)}%)`).join(" | ")} |`);
