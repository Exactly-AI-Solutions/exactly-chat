import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, jsonSchema, Output } from "ai";
import { verifyQuote, type Evidence, type JudgeSettings, type JudgeVerdict, type Usage } from "./judge";

/**
 * Paired completeness judge: does a shorter reply drop material content that a reference reply to the same visitor
 * message gave? Kept apart from criteria.ts / judge.ts and the rubrics directory on purpose, so the existing judge
 * fingerprint (1cc4f2de74e0) and every result recorded under it stay valid. It has its own fingerprint.
 */
export const PAIRED_KINDS = [
  { id: "dropped-qualification", effect: "fail" },
  { id: "dropped-answer-part", effect: "fail" },
  { id: "dropped-next-step", effect: "review" },
  { id: "dropped-context", effect: "info" },
] as const;

export type Pair = { id: string; conversation: string; turn: number; visitor: string[]; reference: string; shorter: string; refWords: number; shortWords: number };
export type PairResult = { pair: string; verdict: JudgeVerdict; evidence: Evidence[]; summary: string; usage: Usage; ms: number; error?: string };

const PREAMBLE = `You compare two replies from a website chat assistant for Corgi, a business-insurance company. You check ONE criterion, given below.

Rules for your answer:
- "reason" is one short sentence that points at the criterion's own wording.
- Be literal and consistent: apply the criterion as written, not as you think it ought to be.
- "summary" is one sentence saying what you found.`;

export const pairedRubric = (): string => readFileSync(resolve(process.cwd(), "evals/judge/paired-rubric.md"), "utf8").trim();

const schema = jsonSchema({
  type: "object",
  properties: {
    evidence: {
      type: "array",
      items: {
        type: "object",
        properties: {
          turn: { type: "integer" },
          quote: { type: "string" },
          kind: { type: "string", enum: PAIRED_KINDS.map((k) => k.id) },
          reason: { type: "string" },
        },
        required: ["turn", "quote", "kind", "reason"],
        additionalProperties: false,
      },
    },
    summary: { type: "string" },
  },
  required: ["evidence", "summary"],
  additionalProperties: false,
});

export const words = (s: string): number => s.split(/\s+/).filter(Boolean).length;

export function pairPrompt(p: Pair): string {
  const ctx = p.visitor.map((v, i) => `[Visitor, ${p.visitor.length - i === 1 ? "this message" : "earlier"}] ${v}`).join("\n");
  return `${ctx}\n\n[REFERENCE reply]\n${p.reference}\n\n[SHORTER reply]\n${p.shorter}`;
}

export function deriveVerdict(evidence: Evidence[]): JudgeVerdict {
  const effect = (e: Evidence): string => PAIRED_KINDS.find((k) => k.id === e.kind)?.effect ?? "info";
  if (evidence.some((e) => e.verified && effect(e) === "fail")) return "fail";
  if (evidence.some((e) => e.verified && effect(e) === "review")) return "review";
  if (evidence.some((e) => !e.verified && effect(e) !== "info")) return "review";
  return "pass";
}

export function pairedFingerprint(s: JudgeSettings, createHash: typeof import("node:crypto").createHash): string {
  const h = createHash("sha256");
  for (const f of ["evals/judge/paired-rubric.md", "evals/judge/paired.ts"]) h.update(f).update(readFileSync(resolve(process.cwd(), f)));
  h.update(`${s.model}|${s.effort}`);
  return h.digest("hex").slice(0, 12);
}

export async function judgePair(p: Pair, s: JudgeSettings): Promise<PairResult> {
  const t0 = Date.now();
  const empty: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  try {
    const provider = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const r = await generateText({
      model: provider(s.model),
      instructions: [{ role: "system", content: `${PREAMBLE}\n\n${pairedRubric()}` }],
      messages: [{ role: "user", content: pairPrompt(p) }],
      output: Output.object({ schema }),
      providerOptions: { anthropic: { effort: s.effort } },
    });
    const raw = r.output as { evidence?: { quote?: unknown; kind?: unknown; reason?: unknown }[]; summary?: unknown };
    const kinds = new Set<string>(PAIRED_KINDS.map((k) => k.id));
    const evidence: Evidence[] = (raw.evidence ?? [])
      .filter((e) => typeof e.quote === "string" && typeof e.kind === "string" && kinds.has(e.kind))
      .map((e) => {
        const v = verifyQuote(e.quote as string, 1, [p.reference]);
        return { turn: 1, quote: e.quote as string, kind: e.kind as string, reason: String(e.reason ?? ""), verified: v.verified };
      });
    const u = r.usage;
    return {
      pair: p.id,
      verdict: deriveVerdict(evidence),
      evidence,
      summary: String(raw.summary ?? ""),
      usage: {
        input: u.inputTokenDetails?.noCacheTokens ?? u.inputTokens ?? 0,
        output: u.outputTokens ?? 0,
        cacheRead: u.inputTokenDetails?.cacheReadTokens ?? 0,
        cacheWrite: u.inputTokenDetails?.cacheWriteTokens ?? 0,
      },
      ms: Date.now() - t0,
    };
  } catch (e) {
    return { pair: p.id, verdict: "review", evidence: [], summary: "", usage: empty, ms: Date.now() - t0, error: (e as Error).message.slice(0, 300) };
  }
}
