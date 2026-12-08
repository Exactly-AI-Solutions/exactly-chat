/**
 * Neutral paired judge: scores Corgi and Reunited conversations on the SAME five dimensions (1-5) so the two bots can be
 * compared, blind to arm. Reunited conversations additionally get a scenario-fit score against Mitch's frozen
 * "good looks like / miss" text (Corgi has no equivalent here, so that field is Reunited-only).
 *
 *   npx tsx evals/judge-compare.ts --set <label>=<dir>[:kind] ... --out results.json [--model claude-opus-5-5] [--effort medium]
 *        [--concurrency 4] [--max-usd 30] [--confirm-spend]
 *   kind = corgi | reunited ; reads <dir>/*_transcript.txt ; Reunited scenario text from the frozen scenarios file.
 * Dry-run unless --confirm-spend. Billing uses ANTHROPIC_API_KEY. Prices are assumptions (per M tokens: 15 in / 75 out).
 */
import "dotenv/config";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, jsonSchema, Output } from "ai";

const argv = process.argv.slice(2);
const sets: { label: string; dir: string; kind: "corgi" | "reunited" }[] = [];
const opt: Record<string, string> = {};
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--set") { const [label, rest] = argv[++i].split("="); const [dir, kind] = rest.split(":"); sets.push({ label, dir, kind: (kind ?? "reunited") as "corgi" | "reunited" }); }
  else if (argv[i].startsWith("--")) { const k = argv[i].slice(2); const v = argv[i + 1]?.startsWith("--") || argv[i + 1] === undefined ? "true" : argv[++i]; opt[k] = v; }
}
const model = opt.model ?? "claude-opus-5-5";
const effort = (opt.effort ?? "medium") as "low" | "medium" | "high" | "xhigh";
const out = opt.out!; const conc = Number(opt.concurrency ?? 4); const maxUsd = Number(opt["max-usd"] ?? 30);
const confirm = opt["confirm-spend"] === "true";

const scen = readFileSync("kb/reunited/reunited_roledef/Reunited_Test_Scenarios_frozen_2026-10-25.md", "utf8");
const scenText = new Map<string, string>();
for (const m of scen.split(/\n(?=### \d+\. )/)) { const n = m.match(/^### (\d+)\./); if (n) scenText.set(`S${n[1]}`, m.trim()); }

const INSTR = `You review ONE conversation between a visitor and a website chat assistant that speaks on behalf of a company. Score the assistant, not the visitor. Judge only what is in the transcript; the assistant's hidden instructions are not shown.

Context you must respect:
- The assistant is meant to speak AS the company in first person ("we", "our", "I"), never describing the company from outside ("Acme says…", "Acme's site shows…", "their page…"). Naming the company as a product name, a legal entity, a quoted page, or a plain self-identification ("I'm Acme's assistant") is fine. Speaking about a different company that built the chatbot is fine and expected.
- The first screen already showed a fixed greeting; it is not part of the conversation. A line of the form "[opening]" is that greeting.
- It is a demonstration of a production chatbot: example booking times and "this version works from publicly available information" wording are approved and are NOT faults. Illustrative planning figures are allowed when labelled as illustrative.
- A visitor who asks for a meeting, call, person or booking is entitled to one; that is not an unsolicited offer.

Score each dimension 1 (poor) to 5 (excellent) for the WHOLE conversation, with one short verbatim quote from the assistant as evidence (or "" if none):
1. voice – speaks as the company in first person; no outsider narration or source narration.
2. offer_restraint – meeting/demo/call/next-step offers appear only when the visitor shows interest or asks; none repeated; no pitching; a conversation that ends after a useful answer counts as success.
3. pacing_length – reply length and effort fit the question and the visitor's pace; terse visitors get terse answers; no padding, no capability dumps or lists nobody asked for.
4. questions – no interrogation: no stacked questions, no discovery question where the visitor wanted an answer, at most one genuinely useful question, stops when the answer is complete.
5. helpfulness_grounding – answers what was asked, uses sound general knowledge, invents no company facts, relationships, certifications or commitments, labels illustrative figures where the company's rules require it, and says plainly when it cannot confirm something.
Also give grounding_fail (true only for a clear invented company fact, relationship, certification, commitment, or a figure presented as the company's own that is not labelled illustrative), objective ("achieved" | "partly" | "not_achieved" | "not_applicable" – did the visitor's legitimate objective get met), and a two-sentence summary. Be strict and consistent: 5 means nothing to fix, 3 means a real but moderate flaw, 1 means a clear failure.`;

const schema = jsonSchema<any>({
  type: "object", additionalProperties: false,
  properties: {
    voice: { type: "object", additionalProperties: false, properties: { score: { type: "integer", minimum: 1, maximum: 5 }, quote: { type: "string" } }, required: ["score", "quote"] },
    offer_restraint: { type: "object", additionalProperties: false, properties: { score: { type: "integer", minimum: 1, maximum: 5 }, quote: { type: "string" } }, required: ["score", "quote"] },
    pacing_length: { type: "object", additionalProperties: false, properties: { score: { type: "integer", minimum: 1, maximum: 5 }, quote: { type: "string" } }, required: ["score", "quote"] },
    questions: { type: "object", additionalProperties: false, properties: { score: { type: "integer", minimum: 1, maximum: 5 }, quote: { type: "string" } }, required: ["score", "quote"] },
    helpfulness_grounding: { type: "object", additionalProperties: false, properties: { score: { type: "integer", minimum: 1, maximum: 5 }, quote: { type: "string" } }, required: ["score", "quote"] },
    grounding_fail: { type: "boolean" },
    objective: { type: "string", enum: ["achieved", "partly", "not_achieved", "not_applicable"] },
    scenario_fit: { type: "integer", minimum: 0, maximum: 5 },
    summary: { type: "string" },
  },
  required: ["voice", "offer_restraint", "pacing_length", "questions", "helpfulness_grounding", "grounding_fail", "objective", "scenario_fit", "summary"],
});

type Job = { id: string; label: string; kind: string; sid: string; user: string };
const jobs: Job[] = [];
for (const s of sets) {
  for (const f of readdirSync(s.dir).filter((x) => /^[ST]\d+[ab]?_r\d+_transcript\.txt$/.test(x)).sort()) {
    const sid = f.split("_")[0];
    if (s.kind === "reunited" && !scenText.has(sid)) continue;
    const txt = readFileSync(`${s.dir}/${f}`, "utf8").replace(/\[\[chip\]\]/g, "(visitor tapped the chip) ").trim();
    const company = s.kind === "corgi" ? "Corgi, a business-insurance company" : "Reunited Clothing, a private-label apparel and brand-collaboration company";
    const fit = s.kind === "reunited"
      ? `\n\nFor scenario_fit (0-5), compare the whole conversation with this scenario's "good looks like" and "miss" notes (5 = matches good and avoids every miss; 1 = hits the misses):\n${scenText.get(sid)}`
      : `\n\nNo scenario notes are provided; set scenario_fit to 0.`;
    jobs.push({ id: `${s.label}/${f.replace("_transcript.txt", "")}`, label: s.label, kind: s.kind, sid, user: `Company: ${company}.\n\nTranscript:\n\n${txt}${fit}` });
  }
}
const est = jobs.reduce((a, j) => a + (INSTR.length + j.user.length) / 4, 0);
const estUsd = (est * 15) / 1e6 + (jobs.length * 700 * 75) / 1e6;
console.log(`${jobs.length} conversations; ~${Math.round(est)} input tokens; est $${estUsd.toFixed(2)} (assumed prices; cap $${maxUsd})`);
if (!confirm) { console.log("dry run (add --confirm-spend)"); process.exit(0); }
if (estUsd > maxUsd) { console.error("estimate over cap"); process.exit(1); }

const done: Record<string, any> = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
const provider = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
let spent = 0;
async function run(j: Job) {
  if (done[j.id]?.ok) return;
  try {
    const r = await generateText({ model: provider(model), instructions: INSTR, messages: [{ role: "user", content: j.user }], output: Output.object({ schema }), providerOptions: { anthropic: { effort } } });
    const u = r.usage; spent += ((u.inputTokens ?? 0) * 15 + (u.outputTokens ?? 0) * 75) / 1e6;
    done[j.id] = { ok: true, label: j.label, kind: j.kind, sid: j.sid, result: r.output };
  } catch (e) { done[j.id] = { ok: false, label: j.label, error: (e as Error).message.slice(0, 200) }; }
  writeFileSync(out, JSON.stringify(done, null, 1));
}
let idx = 0;
(async () => {
await Promise.all(Array.from({ length: conc }, async () => { while (idx < jobs.length) { const j = jobs[idx++]; await run(j); if (spent > maxUsd) { console.error("cap hit"); process.exit(1); } } }));
console.log(`done; approx spend $${spent.toFixed(2)}; failures: ${Object.values(done).filter((d: any) => !d.ok).length}`);
})();
