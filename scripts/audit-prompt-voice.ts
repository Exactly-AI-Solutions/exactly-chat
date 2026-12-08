/**
 * Audit the ASSEMBLED prompt for a client — the exact text the model gets — and
 * report, per source, where the brand is mentioned in the third person and
 * where the text narrates its own sources. Read-only: no DB, no model calls.
 *
 *   npx tsx scripts/audit-prompt-voice.ts \
 *     --kb kb/corgi/v3/Corgi_Runtime_Facts_firstperson_2026-11-02.md \
 *     [--client-dir client-config/corgi] \
 *     [--identity client-config/corgi/spec/identity.json]
 *
 * Legitimate third-person names (legal entities, products, domains) come from
 * the identity file, not from a hand-written regex. Prototype of the
 * assembled-prompt lint in docs/chatbot-spec-and-compiler-design.md.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSystemPromptParts } from "../src/lib/prompt";

type Identity = {
  brand: string;
  allowedThirdPersonNames: {
    legalEntities: string[];
    productsAndLinks: string[];
    domains: string[];
  };
};

function parseArgs(): Record<string, string | undefined> {
  const args = process.argv.slice(2);
  const out: Record<string, string | undefined> = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      out[args[i].slice(2)] = args[i + 1];
      i++;
    }
  }
  return out;
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Allowed names, plus their possessive form ("Corgi's ETFs"), as one regex. */
function allowedNamesPattern(identity: Identity): RegExp {
  const { legalEntities, productsAndLinks, domains } = identity.allowedThirdPersonNames;
  const brand = escapeRegExp(identity.brand);
  const names = [...legalEntities, ...productsAndLinks].map((n) =>
    escapeRegExp(n).replace(brand, `${brand}(?:'s)?`),
  );
  const hosts = domains.map(escapeRegExp);
  return new RegExp([...names, ...hosts].join("|"), "gi");
}

const SOURCE_NARRATION =
  /\b(?:our|the)\s+(?:pages?|site|website|materials?|footer|FAQ|published (?:material|information))\s+(?:say|says|show|shows|state|states|list|lists|describe|describes|give|gives|publish|publishes)\b/gi;

function section(text: string, start: string, end?: string): string {
  const s = text.indexOf(start);
  if (s < 0) return "";
  const e = end ? text.indexOf(end, s + start.length) : -1;
  return text.slice(s, e < 0 ? undefined : e);
}

function snippets(text: string, re: RegExp): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"))) {
    const i = m.index ?? 0;
    out.push(text.slice(Math.max(0, i - 45), Math.min(text.length, i + m[0].length + 55)).replace(/\s+/g, " "));
  }
  return out;
}

function main(): void {
  const args = parseArgs();
  if (!args.kb) {
    console.error("Usage: npx tsx scripts/audit-prompt-voice.ts --kb <file> [--client-dir <dir>] [--identity <file>]");
    process.exit(1);
  }
  const dir = args["client-dir"] ?? "client-config/corgi";
  const identity: Identity = JSON.parse(
    readFileSync(args.identity ?? join(dir, "spec/identity.json"), "utf8"),
  );
  const widget = JSON.parse(readFileSync(join(dir, "widget.json"), "utf8"));
  const kb = readFileSync(args.kb, "utf8");

  const { stable, volatile } = buildSystemPromptParts({
    clientName: identity.brand,
    guidelines: readFileSync(join(dir, "guidelines.md"), "utf8"),
    qaSamples: readFileSync(join(dir, "qa-samples.md"), "utf8"),
    context: kb,
    today: new Date().toISOString().slice(0, 10),
    howToAnswerOverride: widget.howToAnswerOverride,
    exactlyBookingStyle: widget.exactlyBookingStyle,
    examplesHeading: widget.examplesHeading,
    exactlyMeetingNote: widget.exactlyMeetingNote,
  });

  const allowed = allowedNamesPattern(identity);
  const bare = new RegExp(`\\b${escapeRegExp(identity.brand)}\\b`, "g");
  const sections: Record<string, string> = {
    "How to answer (widget.json override or prompt.ts default)": section(stable, "## How to answer", "## About this assistant"),
    "Exactly scaffold (prompt.ts)": section(stable, "## About this assistant", "## Guidelines"),
    "Guidelines (guidelines.md)": section(stable, "## Guidelines", "## Examples"),
    "Examples (qa-samples.md)": section(stable, "## Examples"),
  };

  for (const [name, text] of Object.entries(sections)) {
    const stripped = text.replace(allowed, "<ALLOWED>");
    const brandHits = snippets(stripped, bare);
    const narrationHits = snippets(text, SOURCE_NARRATION);
    console.log(`\n=== ${name} ===`);
    console.log(`  bare "${identity.brand}" mentions (allowed names excluded): ${brandHits.length}`);
    for (const s of brandHits) console.log(`    · …${s}…`);
    console.log(`  source-narration phrases ("our pages say" shape): ${narrationHits.length}`);
    for (const s of narrationHits) console.log(`    · …${s}…`);
  }

  const bullets = kb.split("\n").filter((l) => l.startsWith("- "));
  const withSource = bullets.filter((l) => /Source:/.test(l)).length;
  const withQuote = bullets.filter((l) => /"[^"]{15,}"/.test(l)).length;
  const narratingOwnText = bullets.filter((l) =>
    /\b(page|footer|FAQ|site|guide|post|disclaimers?|press release)\b[^".]{0,40}\b(says?|states?|lists?|describes?|shows?|carries|offers?)\b/i.test(
      l.replace(/"[^"]*"/g, ""),
    ),
  ).length;
  console.log(`\n=== Knowledge base (runtime file) ===`);
  console.log(`  fact bullets: ${bullets.length}`);
  console.log(`  carrying a "Source: <url>" tag: ${withSource}`);
  console.log(`  built around a verbatim quotation: ${withQuote}`);
  console.log(`  narrating a source in their own (unquoted) text: ${narratingOwnText}`);
  console.log(`  prompt size: stable ${stable.length} chars, KB context ${volatile.length} chars`);
}

main();
