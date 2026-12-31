import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { buildSystemPrompt } from "../src/lib/prompt";

// ExactlyChat tenant (2026-12-31): the client IS Exactly, so the shared
// "About this assistant" section (which assumes Exactly built the bot for
// someone else, and carries retired terms wording) must be swapped out.
const base = {
  clientName: "ExactlyChat",
  guidelines: "G",
  qaSamples: "Q",
  context: "C",
  today: "2026-12-31",
};

test("default tenants keep the shared Exactly section", () => {
  const prompt = buildSystemPrompt(base);
  assert.match(prompt, /Exactly \(Exactly AI Solutions\) built and manages this chat assistant/);
  assert.match(prompt, /Never say "30 days' notice"/);
});

test("exactlyIsClient replaces the shared Exactly section with a short note", () => {
  const prompt = buildSystemPrompt({ ...base, exactlyIsClient: true });
  assert.doesNotMatch(prompt, /built and manages this chat assistant/);
  assert.doesNotMatch(prompt, /Never say "30 days' notice"/);
  assert.doesNotMatch(prompt, /Never say "mirror" to a visitor/);
  assert.match(prompt, /You are Exactly's own assistant/);
  assert.match(prompt, /## About this assistant/);
});

const built = existsSync("client-config/exactlychat/kb.md");
test("built ExactlyChat KB keeps internal dev notes and vendor names out", { skip: !built }, () => {
  const kb = readFileSync("client-config/exactlychat/kb.md", "utf8");
  assert.doesNotMatch(kb, /Notes for the dev team/);
  assert.doesNotMatch(kb, /Prototype-only replies/);
  assert.doesNotMatch(kb, /must be confirmed by Matt/);
  assert.doesNotMatch(kb, /\b(Bedrock|Anthropic|OpenAI|Supabase|Vercel|Langfuse)\b/);
  assert.match(kb, /from \$5,000/);
  assert.match(kb, /from \$2,000 a month/);
  assert.match(kb, /30 days/);
});

test("ExactlyChat widget config is first-class: flag on, origins live in the DB not the file", { skip: !built }, () => {
  const widget = JSON.parse(readFileSync("client-config/exactlychat/widget.json", "utf8"));
  assert.equal(widget.exactlyIsClient, true);
  assert.equal(widget.fullKbMode, true);
  assert.equal(widget.voiceGuardEnabled, false);
  assert.equal(Object.keys(widget.openers).length, 17);
});

// EXA-70: the ExactlyChat-specific deployment rules must not override the universal
// "proportionate / questions earn their place / grounded" principles. Static checks on the
// authored text; the behaviour itself is measured by evals/runner (scripts-exactlychat-guidelines)
// and evals/runner/analyze_guidelines.py.
const guidelines = readFileSync("client-config/exactlychat/guidelines.md", "utf8");
const samples = readFileSync("client-config/exactlychat/qa-samples.md", "utf8");

test("guidelines keep the universal principles block", () => {
  assert.match(guidelines, /\*\*Make questions earn their place\.\*\*/);
  assert.match(guidelines, /\*\*Be proportionate\.\*\*/);
  assert.match(guidelines, /\*\*Stay grounded and distinguish what you know\.\*\*/);
});

test("knowledge-base gaps: no canned contact-capture line, no timing promise, offer once", () => {
  assert.doesNotMatch(guidelines, /Leave your website address and a real answer comes back/);
  assert.doesNotMatch(samples, /Leave your website address and a real answer comes back/);
  assert.match(guidelines, /Offer it once per conversation/);
  assert.match(guidelines, /Don't promise timing/);
  assert.match(guidelines, /Skip the offer entirely/);
});

test("declining a test, or saying thanks, ends the turn instead of asking a question", () => {
  assert.doesNotMatch(guidelines, /if the visitor declines, ask what else/);
  assert.match(guidelines, /accept it in a few words and stop/);
  assert.match(guidelines, /\*\*Close cleanly\.\*\*/);
});

test("proportion rules are present and the DFY definition is not forced into every reply", () => {
  assert.match(guidelines, /\*\*Size the reply to the question\.\*\*/);
  assert.match(guidelines, /\*\*Keep the shape conversational\.\*\*/);
  assert.doesNotMatch(guidelines, /First mention of the service is "Done For You \(DFY\)"; after that/);
  assert.match(guidelines, /only when the visitor asks what it means/);
});

test("guidelines still carry no per-turn word or question caps (universal guidance leaves them out on purpose)", () => {
  assert.doesNotMatch(guidelines, /\b(no more than|at most|maximum of|limit of|under) \d+ (words|sentences)\b/i);
});

test("qa-samples include the proportion, gap and closing examples", () => {
  assert.match(samples, /## Example 12: a broad question/);
  assert.match(samples, /## Example 13: a gap in the knowledge base/);
  assert.match(samples, /## Example 14: closing and declining/);
});
