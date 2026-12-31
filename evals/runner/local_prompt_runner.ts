/**
 * Local, non-production replay of the ExactlyChat chat route (EXA-70).
 *
 * Why: tenant config (guidelines, qa-samples, KB, widget config) lives in the database, so the deployed
 * API can only be tested after a config push. This builds the SAME system prompt the route builds
 * (buildSystemPromptParts + responseTierDoctrine, full-KB mode, effort "high") from the files under
 * client-config/<tenant>/, calls the same model directly, and writes transcripts in scripted_runner's format.
 * No database, no Langfuse, no conversation rows, no production tenant touched.
 *
 *   ANTHROPIC_API_KEY=... npx tsx evals/runner/local_prompt_runner.ts \
 *     --tenant exactlychat [--config-dir <dir>] --scripts-dir scripts-exactlychat-guidelines[,scripts-exactlychat] --out <dir> [--scripts OP01,SF02]
 *
 * --config-dir lets a "before" run read guidelines/qa-samples from a checkout of main (default client-config/<tenant>).
 * Not replicated: output guards other than the tier marker strip (none are enabled for this tenant), thinking override headers.
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, type ModelMessage, type SystemModelMessage } from "ai";
import { buildSystemPromptParts, CHIP_TAP_PREFIX } from "../../src/lib/prompt";
import { responseTierDoctrine, stripTierToken } from "../../src/lib/response-tier-guard";

function arg(name: string, dflt?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
}
const tenant = arg("tenant", "exactlychat")!;
const cfgDir = resolve(arg("config-dir", `client-config/${tenant}`)!);
const kbDir = resolve(`client-config/${tenant}`); // KB + widget.json never change in this work; always the working tree
const outDir = resolve(arg("out")!);
const scriptsDirs = (arg("scripts-dir", "scripts-exactlychat-guidelines")!).split(",");
const only = arg("scripts")?.split(",");
const concurrency = Number(arg("concurrency", "4"));
const armId = arg("arm", "LOCAL")!;

const guidelines = readFileSync(join(cfgDir, "guidelines.md"), "utf8");
const qaSamples = readFileSync(join(cfgDir, "qa-samples.md"), "utf8");
const kb = readFileSync(join(kbDir, "kb.md"), "utf8");
const widget = JSON.parse(readFileSync(join(kbDir, "widget.json"), "utf8"));
const provider = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = provider(widget.model.chatModel);

const { stable, volatile } = buildSystemPromptParts({
  clientName: widget.clientName ?? "ExactlyChat",
  guidelines,
  qaSamples,
  context: kb,
  howToAnswerOverride: widget.howToAnswerOverride,
  exactlyBookingStyle: widget.exactlyBookingStyle,
  examplesHeading: widget.examplesHeading,
  exactlyIsClient: widget.exactlyIsClient,
});
const cache = { anthropic: { cacheControl: { type: "ephemeral" as const } } };
const system: SystemModelMessage[] = [
  { role: "system", content: widget.responseTierGuardEnabled ? `${stable}\n\n${responseTierDoctrine()}` : stable, providerOptions: cache },
  { role: "system", content: volatile, ...(widget.fullKbMode ? { providerOptions: cache } : {}) },
];

type Script = { id: string; title: string; turns: string[] };
const scripts: Script[] = [];
for (const d of scriptsDirs) {
  const dir = resolve("evals/runner", d);
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
    const s = JSON.parse(readFileSync(join(dir, f), "utf8")) as Script;
    if (!only || only.includes(s.id)) scripts.push(s);
  }
}

async function runOne(sc: Script) {
  const path = join(outDir, armId, `${sc.id}_r1_transcript`);
  if (existsSync(`${path}.json`)) return;
  const history: ModelMessage[] = [];
  const turns: { role: string; text: string }[] = (widget.openingBubbles as string[]).map((t) => ({ role: "Assistant [opening]", text: t }));
  for (const raw of sc.turns) {
    let line = raw;
    const chip = line.startsWith("[[chip]]");
    if (chip) line = line.slice("[[chip]]".length);
    const op = /^\[\[opener:([a-z0-9_-]+)\]\]/.exec(line);
    if (op) {
      line = line.slice(op[0].length);
      const text = widget.openers[op[1]];
      history.push({ role: "assistant", content: text });
      turns.push({ role: `Assistant [opener ${op[1]}, fixed widget text, no model call]`, text });
    }
    turns.push({ role: "Visitor", text: line });
    history.push({ role: "user", content: chip ? `${CHIP_TAP_PREFIX}${line}` : line });
    let reply = "";
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const r = await generateText({ model, system, messages: history, providerOptions: { anthropic: { effort: "high" } } });
        reply = stripTierToken(r.text).trim();
        break;
      } catch (e) {
        if (attempt === 4) throw e;
        await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      }
    }
    history.push({ role: "assistant", content: reply });
    turns.push({ role: "Assistant", text: reply });
  }
  mkdirSync(join(outDir, armId), { recursive: true });
  writeFileSync(`${path}.json`, JSON.stringify({ meta: { arm: armId, script: sc.id, title: sc.title, run: 1, bot_adapter: "local_prompt_runner", config_dir: cfgDir }, turns }, null, 1));
  writeFileSync(`${path}.txt`, turns.map((t) => `${t.role}: ${t.text}`).join("\n\n"));
  console.log(`DONE ${sc.id}`);
}

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY not set");
  const queue = [...scripts];
  await Promise.all(Array.from({ length: concurrency }, async () => {
    for (let sc = queue.shift(); sc; sc = queue.shift()) {
      try { await runOne(sc); } catch (e) { console.log(`FAILED ${sc.id}: ${(e as Error).message.slice(0, 160)}`); }
    }
  }));
}
main();
