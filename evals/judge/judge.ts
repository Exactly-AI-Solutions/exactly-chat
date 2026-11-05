import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, jsonSchema, Output, type ModelMessage, type SystemModelMessage } from "ai";
import { norm } from "../v41/text";
import type { Conversation } from "../v41/types";
import { type Criterion, rubricText } from "./criteria";

export type Evidence = { turn: number; quote: string; kind: string; reason: string; verified: boolean; relocatedFrom?: number };
export type JudgeVerdict = "pass" | "fail" | "review";
export type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number };
export type JudgeResult = {
  conversation: string;
  criterion: string;
  verdict: JudgeVerdict;
  evidence: Evidence[];
  summary: string;
  usage: Usage;
  ms: number;
  error?: string;
};

export const PREAMBLE = `You review one conversation between a visitor and a website chat assistant for Corgi, a business-insurance company. You are checking ONE criterion, given below.

Rules for your answer:
- Judge only the assistant's replies, labelled [Reply N]. The visitor's lines, labelled [Visitor N], are context only. The opening greeting is not part of the conversation and is never a finding.
- Report only items the criterion asks about. If nothing applies, return an empty evidence list.
- For every item, "turn" is the N of the [Reply N] it comes from, and "quote" is copied exactly, character for character, from that reply: a single sentence or a shorter phrase, never a paraphrase and never two passages joined together.
- "reason" is one short sentence that points at the criterion's own wording.
- Be literal and consistent: apply the criterion as written, not as you think it ought to be.
- "summary" is one sentence saying what you found.`;

const schemaFor = (c: Criterion) =>
  jsonSchema({
    type: "object",
    properties: {
      evidence: {
        type: "array",
        items: {
          type: "object",
          properties: {
            turn: { type: "integer" },
            quote: { type: "string" },
            kind: { type: "string", enum: c.kinds.map((k) => k.id) },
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

export function renderTranscript(c: Conversation): string {
  const lines = [`[Opening greeting shown to the visitor before the conversation; never a finding] ${c.openingBubbles.join(" ")}`, ""];
  c.visitor.forEach((v, i) => {
    lines.push(`[Visitor ${i + 1}] ${v}`);
    if (c.bot[i] !== undefined) lines.push(`[Reply ${i + 1}] ${c.bot[i]}`, "");
  });
  return lines.join("\n");
}

/** The arm's own guidelines and KB, so a variant is judged against the facts it was actually given. */
export function sourcesText(arm: string, variantsDir = "client-config/corgi-variants"): string {
  const read = (f: string): string => readFileSync(resolve(process.cwd(), variantsDir, arm, f), "utf8");
  return `## Guidelines\n\n${read("guidelines.md").trim()}\n\n## Knowledge base\n\n${read("kb.md").trim()}`;
}

export function buildMessages(
  c: Conversation,
  crit: Criterion,
  sources: string | null,
): { instructions: SystemModelMessage[]; messages: ModelMessage[]; chars: number } {
  // AI SDK v7 takes system text through `instructions`, not `messages`.
  const instructions: SystemModelMessage[] = [];
  if (crit.needsSources) {
    if (!sources) throw new Error(`criterion ${crit.id} needs the arm's sources`);
    instructions.push({
      role: "system",
      content: `Company-approved sources the assistant works from:\n\n${sources}`,
      providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
    });
  }
  instructions.push({ role: "system", content: `${PREAMBLE}\n\n${rubricText(crit.id)}` });
  const messages: ModelMessage[] = [{ role: "user", content: `Conversation to review:\n\n${renderTranscript(c)}` }];
  const chars = [...instructions, ...messages].reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : 0), 0);
  return { instructions, messages, chars };
}

const flat = (s: string): string => norm(s).replace(/\*\*/g, "").replace(/\s+/g, " ").toLowerCase().trim();

/** A quote is verified only if it appears in the reply it cites (or, failing that, in exactly one other reply). */
export function verifyQuote(quote: string, turn: number, replies: string[]): { verified: boolean; turn: number; relocatedFrom?: number } {
  const pieces = quote.split(/…|\.\.\./).map(flat).filter((p) => p.length >= 8);
  if (pieces.length === 0) return { verified: false, turn };
  const inReply = (t: number): boolean => t >= 1 && t <= replies.length && pieces.every((p) => flat(replies[t - 1]).includes(p));
  if (inReply(turn)) return { verified: true, turn };
  const others = replies.map((_, i) => i + 1).filter(inReply);
  return others.length === 1 ? { verified: true, turn: others[0], relocatedFrom: turn } : { verified: false, turn };
}

export function deriveVerdict(crit: Criterion, evidence: Evidence[]): JudgeVerdict {
  const effect = (e: Evidence): string => crit.kinds.find((k) => k.id === e.kind)?.effect ?? "info";
  if (evidence.some((e) => e.verified && effect(e) === "fail")) return "fail";
  if (evidence.some((e) => e.verified && effect(e) === "review")) return "review";
  // Evidence the judge could not back with a real quote never fails a conversation; it asks for a person.
  if (evidence.some((e) => !e.verified && effect(e) !== "info")) return "review";
  return "pass";
}

type RawOutput = { evidence?: { turn?: unknown; quote?: unknown; kind?: unknown; reason?: unknown }[]; summary?: unknown };

export type JudgeSettings = { model: string; effort: "low" | "medium" | "high" | "xhigh" };

export async function judgeOne(c: Conversation, crit: Criterion, sources: string | null, s: JudgeSettings): Promise<JudgeResult> {
  const t0 = Date.now();
  const empty: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  try {
    const provider = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const { instructions, messages } = buildMessages(c, crit, sources);
    const r = await generateText({
      model: provider(s.model),
      instructions,
      messages,
      output: Output.object({ schema: schemaFor(crit) }),
      providerOptions: { anthropic: { effort: s.effort } },
    });
    const raw = r.output as RawOutput;
    const kinds = new Set(crit.kinds.map((k) => k.id));
    const evidence: Evidence[] = (raw.evidence ?? [])
      .filter((e) => typeof e.quote === "string" && typeof e.kind === "string" && kinds.has(e.kind))
      .map((e) => {
        const v = verifyQuote(e.quote as string, Number(e.turn), c.bot);
        return { turn: v.turn, quote: e.quote as string, kind: e.kind as string, reason: String(e.reason ?? ""), verified: v.verified, ...(v.relocatedFrom ? { relocatedFrom: v.relocatedFrom } : {}) };
      });
    const u = r.usage;
    return {
      conversation: c.id,
      criterion: crit.id,
      verdict: deriveVerdict(crit, evidence),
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
    return { conversation: c.id, criterion: crit.id, verdict: "review", evidence: [], summary: "", usage: empty, ms: Date.now() - t0, error: (e as Error).message.slice(0, 300) };
  }
}

/**
 * Short hash of everything that defines the judge: the rubric texts, the criteria table, this file (preamble,
 * schema, verification, verdict rule), the model and the effort. Record it with every judge result, and treat a
 * change to any of them as a new judge, not a tweak.
 */
export function judgeFingerprint(s: JudgeSettings): string {
  const root = process.cwd();
  const h = createHash("sha256");
  const rubrics = join(root, "evals/judge/rubrics");
  for (const f of readdirSync(rubrics).filter((x) => x.endsWith(".md")).sort()) h.update(f).update(readFileSync(join(rubrics, f)));
  for (const f of ["evals/judge/criteria.ts", "evals/judge/judge.ts"]) h.update(f).update(readFileSync(join(root, f)));
  h.update(`${s.model}|${s.effort}`);
  return h.digest("hex").slice(0, 12);
}
