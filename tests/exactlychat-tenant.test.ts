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
