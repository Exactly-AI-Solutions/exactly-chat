/**
 * Builds the Reunited port of the Corgi voice/role-definition work (2026-11-12).
 * Nothing here touches the database or the live client.
 *
 *   RA  live Reunited config as of 2026-11-12 (guidelines, empty qa, widget) + the KB currently ingested (kb/reunited/ingest).
 *   RB  RA + the updated KB (kb/reunited/reunited_roledef/reunited-facts-*.md). Config files identical to RA.
 *   RV  RB + the voicing port: first-person edits to the Guidelines and the widget override, the Reunited role definition
 *       (client-config/reunited-variants/SOURCES/reunited_role_definition.md) prepended to the override, and the Corgi E6
 *       Exactly-meta guideline edits (plain "built from" answer, "mirror" allowed, Exactly named).
 *
 * Writes client-config/reunited-variants/<id>/{guidelines.md,qa-samples.md,widget.json} and MANIFEST.json.
 * Run: npx tsx evals/build-reunited-variants.ts
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Edit = { id: string; from: string; to: string; why: string };
const sha = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 16);
function apply(text: string, edits: Edit[], where: string): string {
  let out = text;
  for (const e of edits) {
    const n = out.split(e.from).length - 1;
    if (n !== 1) throw new Error(`${where}: edit ${e.id} expected exactly 1 match, found ${n}`);
    out = out.replace(e.from, () => e.to);
  }
  return out;
}

const LIVE = "client-config/reunited";
const OUT = "client-config/reunited-variants";
const ROLE = "client-config/reunited-variants/SOURCES/reunited_role_definition.md";

const GUIDELINES_V: Edit[] = [
  { id: "RG1-absence", from: `Never say "Reunited has no ___," "Reunited doesn't ___," "they've never ___" from an absence.`, to: `Never say "we have no ___," "we don't ___," "we've never ___" from an absence.`, why: "First-person form of the absence rule (Corgi line 74 equivalent). Absence is still never a denial." },
  { id: "RG2-absence-plain", from: `say plainly that it's not something the published site covers, and help with what you can.`, to: `say plainly that you don't have that detail, and help with what you can.`, why: "Corgi rule 6: no 'the published site covers'." },
  { id: "RG3-self-description", from: `attribute it — "their site describes them as…" — rather than asserting it as settled.`, to: `speak it as a claim we make about ourselves — "we describe ourselves as…" — rather than asserting it as settled.`, why: "Corgi line 76 equivalent (Mark's ruling): claims spoken in first person as claims, not narrated." },
  { id: "RG4-press-image", from: `Say "press coverage shown on their site reports…".`, to: `Say "press coverage on our site reports…".`, why: "Third-person site narration to first person; the not-independently-checked meaning is unchanged." },
  { id: "RG5-founding-year", from: `State it plainly — "Reunited was founded in 2011" —`, to: `State it plainly — "We were founded in 2011" —`, why: "Speech example in first person." },
  { id: "RG6-logos", from: `shown on their Retail Partners page" — never "Reunited supplies Macy's."`, to: `shown on our Retail Partners page" — never "we supply Macy's."`, why: "Speech example in first person; displayed-logo limit unchanged." },
  { id: "RG7-agency-wall", from: `"that's not something our materials establish."`, to: `"that's not something I can confirm."`, why: "Corgi rule 6: no 'our materials establish'." },
  { id: "RG8-minimum", from: `Never say "our minimum is," "Reunited charges," or commit`, to: `Never say "our minimum is," "we charge," or commit`, why: "Speech example in first person." },
  { id: "RG9-built-from-plain", from: `The visitor has already seen this on the first screen; do not repeat it unless asked directly what the assistant is built from or what it's trained on — then quote it exactly, word for word:`, to: `The visitor has already seen this on the first screen. If asked what the assistant is built from or where its information comes from, answer in plain words: it was built from Reunited's public website and selected public sources. Do not claim it has caught everything on the site, and do not say everything it knows is public. Do not recite the disclosure for that question. Quote it exactly, word for word, only if the visitor asks about the disclaimer itself:`, why: "Exactly Meta KB v1.4 entry 11 / Draft 3 B9 (same change as Corgi E6)." },
  { id: "RG10-mirror-allowed", from: `Never say "simulated," "demo," or "mirror," and never describe`, to: `Never say "simulated" or "demo," and never describe`, why: "Matt lifted the ban on 'mirror' (2026-11-09)." },
  { id: "RG11-exactly-naming", from: `and that in production the team would confirm it.\n`, to: `and that in production the team would confirm it.\n\nIn answers about Exactly or ExactlyChat, make clear which company is meant. Name Exactly wherever "we" could be read as Reunited, and call the visitor's company "you".\n`, why: "Draft 3 'Corgi configuration' line, same as Corgi E6." },
  { id: "RG12-booking-dates", from: `**Tuesday, November 3rd at 10:00 AM ET**, **Wednesday, November 4th at 2:00 PM ET**, and **Thursday, November 5th at 11:00 AM ET**`, to: `**Tuesday, November 17th at 10:00 AM ET**, **Wednesday, November 18th at 2:00 PM ET**, and **Thursday, November 19th at 11:00 AM ET**`, why: "The Nov 3-5 example slots had passed (today 2026-11-12); Matt said update them, booking is otherwise out of scope." },
];

const OVERRIDE_V: Edit[] = [
  { id: "RW1", from: `every fact about Reunited Clothing: what it does, its capabilities, relationships, people, policies and figures.`, to: `every fact about us: what we do, our capabilities, relationships, people, policies and figures.`, why: "Instruction register in first person." },
  { id: "RW2", from: `Never present general knowledge as a Reunited fact, figure, policy or commitment`, to: `Never present general knowledge as our fact, figure, policy or commitment`, why: "Same." },
  { id: "RW3", from: `When the context states a fact about Reunited, say it plainly`, to: `When the context states a fact about us, say it plainly`, why: "Same." },
  { id: "RW4", from: `say plainly that it isn't something the published material covers.`, to: `say plainly that it isn't something you can confirm.`, why: "Guidelines forbid 'the published material'; the override contradicted it (Corgi W4)." },
  { id: "RW5", from: `prefer it over Reunited Clothing's own material`, to: `prefer it over our own material`, why: "Same." },
  { id: "RW6", from: `answer in plain language as Reunited Clothing.`, to: `answer in plain language, in our own voice.`, why: "Same." },
  { id: "RW7", from: `Stay on the subject of Reunited Clothing and the visitor's apparel needs.`, to: `Stay on the subject of our business and the visitor's apparel needs.`, why: "Same." },
];

const nest = (md: string): string =>
  md.split("\n").filter((l) => !/^# /.test(l)).map((l) => l.replace(/^(#{2,3}) /, "#$1 ")).join("\n").trim();

const guidelines = readFileSync(join(LIVE, "guidelines.md"), "utf8");
const widgetRaw = readFileSync(join(LIVE, "widget.json"), "utf8");
const widget = JSON.parse(widgetRaw) as { howToAnswerOverride: string };
const role = readFileSync(ROLE, "utf8");

const guidelinesV = apply(guidelines, GUIDELINES_V, "guidelines.md (RV)");
const widgetV = {
  ...widget,
  howToAnswerOverride: `${nest(role)}\n\n### Answering rules\n\n${apply(widget.howToAnswerOverride, OVERRIDE_V, "howToAnswerOverride (RV)").trim()}`,
};


// RC = RV conformed to Corgi's E6 config (2026-11-12, Matt: "however Corgi handles its config, Reunited should do the same").
const GUIDELINES_C: Edit[] = [
  { id: "RG13-chip-taps", from: `- **Bare chip taps.** After a bare chip tap, give a short acknowledgment that hands the lead back. Don't sort the visitor or describe the product.`, to: `- **Chip taps.** Treat a chip tap as an indication of the visitor's intent. Respond naturally to what the chip offers. Ask a question when it genuinely helps the visitor move forward, but don't use the selection as an excuse to qualify, pitch, or describe products they haven't asked about. If the visitor is simply exploring, let them lead.`, why: "Corgi's chip rule (identical universal text in both clients' Guidelines otherwise). Reunited's own 'bare chip' variant was the older divergence." },
  { id: "RG14-open-with", from: `Open with two bubbles, first person:

> Reunited Clothing designs and manufactures private label apparel for retailers and brands, and builds collaborations with talent.
>
> Where do you want to start?

Chips:`, to: `The visitor has already seen the opening greeting on screen, so don't repeat or restate it in your replies.\n\nChips:`, why: "Corgi G6: the widget shows the locked greeting; the 'Open with' text contradicted it." },
];
const FLAGS_C = { fullKbMode: true, allowThinkingEffortOverride: true, demoOfferLimit: true, voiceGuardEnabled: true, responseTierGuardEnabled: true };

const guidelinesC = apply(guidelinesV, GUIDELINES_C, "guidelines (RC)");
const widgetC = { ...widgetV, ...FLAGS_C };
// RD = RC minus the older Reunited-only rules that restate facts the updated KB already carries
// (address, emails, phone absence, expired claims, talent-agency logos, page links) or that no KB entry
// or frozen scenario asks for (overview-ordering paragraph). The turnkey spelling rule is deliberately KEPT (Matt, 2026-11-12). Matt, 2026-11-12: "Whatever older
// rules were attached to Reunited, unless they are in the KB or test scenarios, are safe to consider outdated."
const LEGACY_PREFIXES: { id: string; prefix: string; why: string }[] = [
  { id: "RG16-phone", prefix: "**Never state a telephone number", why: "KB RC-004 carries the absence and the email routes." },
  { id: "RG17-address", prefix: "**When asked where Reunited is located", why: "KB RC-002 carries the address." },
  { id: "RG18-page-links", prefix: "**Give the real page when", why: "KB blocks carry their own source URLs." },
  { id: "RG19-talent-logos", prefix: "- **Six of the logos on the Collaborations", why: "KB carries the Teall/CAA/UTA/WME note." },
  { id: "RG20-expired-claims", prefix: "- **Never state an expired claim", why: "KB carries the GRS/CCS and 2025 pledge entries with their dates." },
  { id: "RG21-overview-order", prefix: "  **A general overview also leads", why: "Pre-voicing ordering rule; scenario 4 only asks for a short answer in the company's voice." },
];
function dropLines(text: string, rules: typeof LEGACY_PREFIXES): string {
  let out = text;
  for (const r of rules) {
    const lines = out.split("\n");
    const idx = lines.findIndex((l) => l.startsWith(r.prefix));
    if (idx < 0) throw new Error(`legacy rule not found: ${r.id}`);
    lines.splice(idx, 1);
    out = lines.join("\n").replace(/\n{3,}/g, "\n\n");
  }
  return out;
}
const guidelinesD = dropLines(guidelinesC, LEGACY_PREFIXES);
const widgetD = widgetC;

// RE = RD + the shared answer-first rule (identical text to Corgi E7).
const GUIDELINES_E: Edit[] = [
  { id: "SHARED-ask-only-when-it-helps", from: `- **First replies.** Keep the first reply to a simple or exploratory question short, and let the visitor lead from there.`, to: `- **First replies.** Keep the first reply to a simple or exploratory question short, and let the visitor lead from there.\n- **Ask only when it helps.** Lead with the answer to what was asked. Ask a question only when you sense the visitor wants more, is unsure, or seems confused, and the answer would let you help them better. Never ask a question just to keep the conversation going or to seem engaged or helpful, never ask before answering a visitor who wants an answer or said they don't want questions, and never put more than one question in a reply. When the answer is complete and nothing suggests the visitor wants more, stop. Match the visitor's pace: a short or one-fact question gets a short answer with at most one useful detail, and a terse visitor gets a terse reply. Don't list options, capabilities or background nobody asked about.`, why: "Shared universal rule (Matt, 2026-11-12): judge pass found questions/pacing the weakest dimensions for both bots; Matt: ask only if the visitor seems to want more, unsure or confused, never just to seem helpful." },
];
const guidelinesE = apply(guidelinesD, GUIDELINES_E, "guidelines (RE)");

const variants = [
  { id: "RA", guidelines, widget: widgetRaw, kb: "kb/reunited/ingest", edits: [] as Edit[] },
  { id: "RB", guidelines, widget: widgetRaw, kb: "kb/reunited/reunited_roledef/reunited-facts-*.md", edits: [] },
  { id: "RV", guidelines: guidelinesV, widget: JSON.stringify(widgetV, null, 2) + "\n", kb: "kb/reunited/reunited_roledef/reunited-facts-*.md", edits: [...GUIDELINES_V, ...OVERRIDE_V] },
  { id: "RC", guidelines: guidelinesC, widget: JSON.stringify(widgetC, null, 2) + "\n", kb: "kb/reunited/reunited_roledef/reunited-facts-*.md (full-KB mode, passed via --kb)", edits: [...GUIDELINES_V, ...OVERRIDE_V, ...GUIDELINES_C] },
  { id: "RD", guidelines: guidelinesD, widget: JSON.stringify(widgetD, null, 2) + "\n", kb: "kb/reunited/reunited_roledef/reunited-facts-*.md (full-KB mode, passed via --kb)", edits: [...GUIDELINES_V, ...OVERRIDE_V, ...GUIDELINES_C, ...LEGACY_PREFIXES.map((r) => ({ id: r.id, from: r.prefix, to: "", why: r.why }))] },
  { id: "RE", guidelines: guidelinesE, widget: JSON.stringify(widgetD, null, 2) + "\n", kb: "kb/reunited/reunited_roledef/reunited-facts-*.md (full-KB mode, passed via --kb)", edits: [...GUIDELINES_V, ...OVERRIDE_V, ...GUIDELINES_C, ...LEGACY_PREFIXES.map((r) => ({ id: r.id, from: r.prefix, to: "", why: r.why })), ...GUIDELINES_E] },
];
const manifest: Record<string, unknown> = { note: "Generated by evals/build-reunited-variants.ts. Do not edit by hand.", roleDefinition: { path: ROLE, sha256_16: sha(role) }, variants: {} };
for (const v of variants) {
  const dir = join(OUT, v.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "guidelines.md"), v.guidelines);
  writeFileSync(join(dir, "qa-samples.md"), "");
  writeFileSync(join(dir, "widget.json"), v.widget);
  (manifest.variants as Record<string, unknown>)[v.id] = { kb: v.kb, guidelinesSha: sha(v.guidelines), widgetSha: sha(v.widget), edits: v.edits.map((e) => ({ id: e.id, why: e.why })) };
}
writeFileSync(join(OUT, "MANIFEST.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log("built RA, RB, RV, RC, RD, RE in", OUT);
