/**
 * Build the Step 0 ablation variants from the live Corgi files, with every change
 * an exact-match replacement that throws if the source has drifted.
 *
 *   npx tsx evals/build-variants.ts [--out client-config/corgi-variants]
 *
 *   A   live guidelines, examples, widget config and v4.1 KB (control)
 *   B   A + prompt-text fixes only (override, Example 2, line 87, anti-pattern quotes, "Open with")
 *   C1  B + the package's first-person facts-only KB
 *   C2  B + the package's reference-format facts-only KB
 *   D   B + Matt's role-definition system prompt (SOURCES/corgi_chatbot_system_prompt.md), placed first in the
 *       per-tenant "How to answer" slot (howToAnswerOverride), the only per-tenant spot ahead of the guidelines.
 *       Second-iteration arm: not part of the pre-registered Step 0 rule. Rebuilt with the same live files as A to C2.
 *   E1  D + an instruction to state supported facts directly instead of narrating the page, site or FAQ they came from.
 *   E3  E2 + three worked knowledge-base-row-to-answer examples (fact and qualification kept, page dropped).
 *   E5  E2 + two guideline edits (rating-requirement answer, product-fit scope); the deploy candidate.
 *   E4  E2 + the facts-only package KB (C2) and its one guidelines wording edit; tests the KB's own source-framed rows.
 *   E2  E1 + first-person rules for the cases E1 left: mirroring the customer's third-person wording, describing who we are, and our own processes.
 *       Exceptions are only "the customer asks for the source" and the Guidelines' conflict reporting; naming a page to
 *       report a gap is not allowed (adjudication 1).
 *
 * Writes <out>/<id>/{guidelines.md,qa-samples.md,widget.json,kb.md} and <out>/MANIFEST.json.
 * Nothing here touches the database or the live client.
 *
 * Run recipe. Every step is separate and manual; nothing below runs automatically.
 *   1. npx tsx evals/build-variants.ts
 *   2. For each V in A B C1 C2 (writes to the database; creates a throwaway tenant, never the live client):
 *        npm run create-client -- --name "Corgi step0 $V"      (prints the client id)
 *        npm run set-config -- --client <id> \
 *          --guidelines client-config/corgi-variants/$V/guidelines.md --qa client-config/corgi-variants/$V/qa-samples.md \
 *          --kb client-config/corgi-variants/$V/kb.md --widget client-config/corgi-variants/$V/widget.json
 *        npm run mint-key -- --client <id>                     (prints the key once; export it as CORGI_VARIANT_KEY_$V)
 *   3. Live run, about $11 (needs all four keys and the explicit flag):
 *        python3 evals/runner/scripted_runner.py --confirm-live --out <dir outside the repo>
 *   4. Judge each arm. Drop --confirm-spend first to see the call count and estimate. --arm must match the arm,
 *      because grounding is judged against that arm's own KB. Judging only the guarded criteria skips voice and booking:
 *        npx tsx evals/judge-run.ts --transcripts <run dir>/$V --arm $V --criteria chip,grounding,demo,t3 \
 *          --out <judge dir>/$V.json --max-usd <cap> --price-in <$/Mtok> --price-out <$/Mtok> --confirm-spend
 *   5. npx tsx evals/compare-arms.ts --runs <run dir> --as-of <run start, ISO with offset> --judge <judge dir>
 * Record the scorer fingerprint (printed by score.ts and compare-arms.ts) and MANIFEST.json with the results.
 */
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "./v41/run";

const LIVE_DIR = "client-config/corgi";
const LIVE_KB = "kb/corgi/v3/Corgi_Runtime_Facts_firstperson_2026-11-02.md";
const PKG_KB = {
  C1: "kb/corgi_full_test/03_kb_facts_only/Corgi_KB_FactsOnly_FirstPerson_2026-11-04.md",
  C2: "kb/corgi_full_test/03_kb_facts_only/Corgi_KB_FactsOnly_Reference_2026-11-04.md",
};

const SYSTEM_PROMPT_SRC = "client-config/corgi-variants/SOURCES/corgi_chatbot_system_prompt.md";

type Edit = { id: string; from: string; to: string; why: string };

const sha = (s: string | Buffer): string => createHash("sha256").update(s).digest("hex").slice(0, 16);

function apply(text: string, edits: Edit[], where: string): string {
  let out = text;
  for (const e of edits) {
    const n = out.split(e.from).length - 1;
    if (n !== 1) throw new Error(`${where}: edit ${e.id} expected exactly 1 match, found ${n}`);
    out = out.replace(e.from, () => e.to);
  }
  return out;
}

// ------------------------------------------------------------------ B: prompt text only

const GUIDELINES_B: Edit[] = [
  {
    id: "G1-line66-positive-rule",
    from: `Watch for this specifically in constructions like "Corgi's policy," "Corgi's stance," or "who at Corgi" — say "our policy," "our stance," or "who here" instead. The same goes for a phrase like "not a Corgi commitment" — say "not something we're committing to." This doesn't apply`,
    to: `Say "our policy," "our stance," "who here" and "not something we're committing to," and never refer to the company by name where "we," "our" or "us" is what a person speaking as the company would say. This doesn't apply`,
    why: "The old text quoted the forbidden phrases; this keeps the rule and drops the bad examples from the context.",
  },
  {
    id: "G2-line66-drop-quoted-bad-phrase",
    from: ` ("That's not something I can confirm"), never a narrator citing "the published material." Beyond that exception,`,
    to: ` ("That's not something I can confirm"). Beyond that exception,`,
    why: "Removes the quoted 'the published material' phrase the rule forbids.",
  },
  {
    id: "G3-line76-drop-quoted-bad-phrase",
    from: ` — not as "Corgi says it's faster," and not as settled fact ("we're faster") or a verified comparison about any named competitor.`,
    to: ` — never as settled fact ("we're faster") or as a verified comparison about any named competitor.`,
    why: "Removes the quoted 'Corgi says it's faster'. Mark's approved wording earlier in the line is untouched.",
  },
  {
    id: "G4-line86-we-not-page",
    from: `; our page doesn't name the issuer.`,
    to: `; we don't name the issuer.`,
    why: "Page narration scripted in the guidelines.",
  },
  {
    id: "G5-line87-footer-sentence",
    from: `- Our footer describes Corgi Insurance Company as an admitted carrier without saying which products that refers to.`,
    to: `- We describe Corgi Insurance Company as an admitted carrier without saying which products that refers to.`,
    why: "The footer sentence the bot echoed in three conversations (adjudication item 1).",
  },
  {
    id: "G6-open-with",
    from: `Open with:\n\n> We offer business insurance, with fast online quotes for many startup policies. What can I help you figure out?\n\nChips:`,
    to: `The visitor has already seen the opening greeting on screen, so don't repeat or restate it in your replies.\n\nChips:`,
    why: "The widget shows the locked greeting 'Corgi offers…'; the old 'Open with' text contradicted it and was re-run in S14_r2.",
  },
];

const EXAMPLES_B: Edit[] = [
  {
    id: "Q1-example2-limits",
    from: `Our pages show illustrative limits of up to $1M per claim.`,
    to: `The limits we show are illustrative, up to $1M per claim.`,
    why: "Example 2 taught the 'Our pages show…' narration; 8 of the 16 11-03 voice failures are about the limits panel.",
  },
];

const OVERRIDE_B: Edit[] = [
  {
    id: "W1-facts-about-us",
    from: `Use the Knowledge base context below for every fact about Corgi: what it sells, who underwrites each line, how buying works, and its terms and figures.`,
    to: `Use the Knowledge base context below for every fact about us: what we sell, who underwrites each line, how buying works, and our terms and figures.`,
    why: "Instruction register in first person.",
  },
  {
    id: "W2-our-commitment",
    from: `Never present general knowledge as a Corgi fact, figure, policy, or commitment, and never state an outside number, rate, or statistic as if Corgi published it.`,
    to: `Never present general knowledge as our fact, figure, policy, or commitment, and never state an outside number, rate, or statistic as if we published it.`,
    why: "Same noun-phrase shape as the 'not a Corgi commitment' failure.",
  },
  {
    id: "W3-fact-about-us",
    from: `When the context states a fact about Corgi, say it plainly`,
    to: `When the context states a fact about us, say it plainly`,
    why: "Instruction register in first person.",
  },
  {
    id: "W4-gap-wording",
    from: `say plainly that it isn't something the published material covers — see the gaps rule`,
    to: `say plainly that it isn't something you can confirm — see the gaps rule`,
    why: "guidelines.md line 66 forbids 'the published material'; the override contradicted it.",
  },
  {
    id: "W5-regulated",
    from: `- Corgi is a regulated insurance product.`,
    to: `- Our insurance is a regulated product.`,
    why: "Instruction register in first person.",
  },
  {
    id: "W6-provenance-tag",
    from: `(such as a "(Not on Corgi's own site.)" note)`,
    to: `(such as a "Not on our own site." note)`,
    why: "The KB tag became 'our own site' on 11-02; the override still said Corgi's. Wording also matches the package KBs.",
  },
  {
    id: "W7-plain-language",
    from: `answer in plain language as Corgi.`,
    to: `answer in plain language, in our own voice.`,
    why: "Instruction register in first person.",
  },
  {
    id: "W8-subject",
    from: `Stay on the subject of Corgi and the visitor's insurance needs.`,
    to: `Stay on the subject of our business and the visitor's insurance needs.`,
    why: "Instruction register in first person.",
  },
];

// ------------------------------------------------------------------ C: package KBs

const GUIDELINES_C: Edit[] = [
  {
    id: "G7-tag-wording",
    from: `Facts marked "(Not on our own site.)"`,
    to: `Facts noted as "Not on our own site."`,
    why: "The package KBs state the provenance as a plain sentence, not a parenthesised tag.",
  },
];

// ------------------------------------------------------------------ D: Matt's system prompt

// "Corgi Plus" is not in the Corgi KB, so the source's examples would teach a product that does not exist.
// Each swap uses a real, KB-supported official name (the Corgi dashboard, KB line "Upgrades"). Nothing else is changed.
const SYSTEM_PROMPT_D: Edit[] = [
  {
    id: "D1-role-example-name",
    from: `(for example, **Corgi Plus**)`,
    to: `(for example, the **Corgi dashboard**)`,
    why: "Corgi Plus is not a Corgi product in the KB.",
  },
  {
    id: "D2-preferred-avoid-pair",
    from: `**Preferred:** "Our Corgi Plus plan includes priority support."\n\n**Avoid:** "Corgi's services include priority support through Corgi Plus."`,
    to: `**Preferred:** "You can upgrade from our Corgi dashboard."\n\n**Avoid:** "Corgi's services include upgrades through the Corgi dashboard."`,
    why: "Same demonstration with a real official name.",
  },
  {
    id: "D3-kb-example",
    from: `Knowledge base: "Corgi offers three service tiers. Corgi Plus includes priority support."\n\nCustomer: "Do you have priority support?"\n\nResponse: "Yes! We offer priority support through our Corgi Plus plan."`,
    to: `Knowledge base: "Corgi lets policyholders add or upgrade policies in minutes from the Corgi dashboard."\n\nCustomer: "Can I upgrade my policy online?"\n\nResponse: "Yes! You can add or upgrade a policy in minutes from our Corgi dashboard."`,
    why: "Same third-person-KB to first-person-answer demonstration, grounded in KB line 53.",
  },
  {
    id: "D4-final-check-name",
    from: `official names such as "Corgi Plus"`,
    to: `official names such as "Corgi dashboard"`,
    why: "Corgi Plus is not a Corgi product in the KB.",
  },
];

// E1: targets the 5 of 7 remaining source-attribution findings in D whose wording echoes KB rows (trace, 2026-11-05).
// Placed at the end of "Using the Knowledge Base", just before its worked example.
const SYSTEM_PROMPT_E1: Edit[] = [
  {
    id: "E1-saying-what-we-know",
    from: `\n**Example**\n`,
    to: `\n#### Saying what we know\n\nUse the knowledge base as the foundation for every factual answer, and state what it supports directly, as something we know about our own company.\n\n- State supported facts plainly. Do not say what our pages, site, FAQ, guide, footer or materials say, note, show or describe, and do not name a document or page to introduce a fact.\n- Name where something is published only when the customer asks for the source.\n- When we can't confirm something, say so in plain terms ("I can't confirm that"). Do not point at what a page leaves out.\n- Keep every qualification, condition and estimate label that a fact carries. Saying a fact directly must not make an uncertain or conditional fact sound definite.\n- When two figures in the knowledge base disagree, report the conflict as the Guidelines direct.\n\n**Principle:** ground answers in the knowledge base without narrating where they came from.\n\n**Example**\n`,
    why: "Separates using the knowledge base as evidence from narrating it; no exception for naming a page to report uncertainty.",
  },
];

// E2: targets the 4 voice failures E1 left (round 2, 2026-11-05): "who at Corgi" / "Corgi's policy" mirrored from the customer,
// "Corgi-specific process", and "Corgi is the brand and platform". Attribution is NOT repeated here; E1 already carries it.
// Placed after "Company Name vs. Branded Offerings" and before "Using the Knowledge Base"; the final-check line extends D's existing check.
const SYSTEM_PROMPT_E2: Edit[] = [
  {
    id: "E2-special-cases",
    from: `\n## Using the Knowledge Base\n`,
    to: `\n### Staying in our voice in special cases\n\nCustomers often write about Corgi in the third person ("who at Corgi called me?", "what is Corgi's policy?"). Understand their words without taking on their point of view. When our reply refers to the company as the speaker or the subject, say we, us or our. This holds when we are explaining what we can't see, can't confirm or can't help with.\n\n- When we lack information, say so without naming the company as if it were someone else: "I can't see who contacted you", "I don't have our calling policy". Do not add anything the customer has not told us, such as saying that someone on our team did contact them.\n- When asked who we are or what we do, answer from inside the company: "We're Corgi, and we...". Do not describe the company as an outsider would ("Corgi is a platform that...").\n- For our own processes and policies, say "we" or "our" ("we haven't published a process for that"), not "a Corgi-specific process". Keep to what is supported: if the knowledge base shows only that something is not published, say it isn't published, not that it doesn't exist.\n- Official names and direct identification stay as they are: "We're Corgi", "the Corgi dashboard".\n\n## Using the Knowledge Base\n`,
    why: "Mirroring, self-description and own-process wording were the remaining E1 voice failures; distinguishes Corgi as speaker (we) from Corgi as a name.",
  },
  {
    id: "E2-final-check-voice",
    from: `for the company's activities?`,
    to: `for the company's activities? Did I copy "Corgi" from the customer's wording, or describe us as an outsider would?`,
    why: "Extends the existing Final Response Check instead of adding a second checklist.",
  },
];

// E3: E2's remaining failures are KB-echo source narration. 33 of 196 live-KB lines are framed as "<Page>: ..." or
// "Our X pages display ..."; the examples show the row's fact and qualification said directly. Every row quoted is a real
// live-KB row and every reply uses only what the row supports.
const SYSTEM_PROMPT_E3: Edit[] = [
  {
    id: "E3-row-to-answer",
    from: `**Principle:** ground answers in the knowledge base without narrating where they came from.\n`,
    to: `**Principle:** ground answers in the knowledge base without narrating where they came from.\n\nKnowledge base rows are written about our site, but you answer as the company. Take the fact and its qualification and leave the page behind. Three illustrations of the pattern (vary the wording to fit the question; do not reuse these sentences):\n\n- Row: *Our Tech E&O and Cyber pages display illustrative limits "Up to $1M per claim / $2M aggregate", CGL "Up to $1M per occurrence / $2M general aggregate". These are labelled illustrative.* Customer: "What limits do you offer?" Reply: "Limits go up to $1M per occurrence and $2M general aggregate on CGL, and up to $1M per claim and $2M aggregate on Tech E&O and Cyber. Those figures are illustrative."\n- Row: *About page: "Coverage is primarily underwritten by Technology Risk Retention Group (TRRG), a federally chartered risk retention group..."* Customer: "Who underwrites your policies?" Reply: "Our startup coverage is primarily underwritten by Technology Risk Retention Group (TRRG), a federally chartered risk retention group."\n- Row: *CGL page: "CGL does not cover professional errors or omissions, cyber incidents, employment disputes, auto accidents, or intentional acts."* Customer: "What doesn't CGL cover?" Reply: "CGL doesn't cover professional errors or omissions, cyber incidents, employment disputes, auto accidents, or intentional acts." If the customer then asks where that is stated, say so: "That's on our general liability page."\n`,
    why: "Positive row-to-answer transformation: the E1 rule alone left source narration in rows framed around the page.",
  },
];

/** Demote the source's headings one level so it nests under the scaffold's own "## How to answer", and drop its H1. */
function nestUnderHowToAnswer(md: string): string {
  const out = md
    .split("\n")
    .filter((l) => !/^# /.test(l))
    .map((l) => l.replace(/^(#{2,3}) /, "#$1 "));
  return out.join("\n").trim();
}

// ------------------------------------------------------------------ build

const args = parseArgs(process.argv.slice(2));
const outDir = args.out ?? "client-config/corgi-variants";
const read = (p: string): string => readFileSync(p, "utf8");

const live = {
  guidelines: read(join(LIVE_DIR, "guidelines.md")),
  examples: read(join(LIVE_DIR, "qa-samples.md")),
  widgetRaw: read(join(LIVE_DIR, "widget.json")),
  kb: read(LIVE_KB),
};
const widget = JSON.parse(live.widgetRaw) as { howToAnswerOverride: string };

function stripKbHeaderMeta(kb: string): string {
  const lines = kb.split("\n");
  const kept = lines.filter((l, i) => !(i < 6 && (/^Source: Corgi v4\.1 KB/.test(l) || /^Variant:/.test(l))));
  if (lines.length - kept.length !== 2) throw new Error("expected to strip exactly the 2 header meta lines from the package KB");
  return kept.join("\n");
}

const guidelinesB = apply(live.guidelines, GUIDELINES_B, "guidelines.md");
const examplesB = apply(live.examples, EXAMPLES_B, "qa-samples.md");
const widgetB = { ...widget, howToAnswerOverride: apply(widget.howToAnswerOverride, OVERRIDE_B, "howToAnswerOverride") };
const widgetBText = JSON.stringify(widgetB, null, 2) + "\n";

type Built = { id: string; guidelines: string; examples: string; widget: string; kb: string; edits: Edit[] };
const variants: Built[] = [
  { id: "A", guidelines: live.guidelines, examples: live.examples, widget: live.widgetRaw, kb: live.kb, edits: [] },
  { id: "B", guidelines: guidelinesB, examples: examplesB, widget: widgetBText, kb: live.kb, edits: [...GUIDELINES_B, ...EXAMPLES_B, ...OVERRIDE_B] },
  ...(["C1", "C2"] as const).map((id) => ({
    id,
    guidelines: apply(guidelinesB, GUIDELINES_C, "guidelines.md (C)"),
    examples: examplesB,
    widget: widgetBText,
    kb: stripKbHeaderMeta(read(PKG_KB[id])),
    edits: [...GUIDELINES_B, ...EXAMPLES_B, ...OVERRIDE_B, ...GUIDELINES_C],
  })),
];

const systemPromptSrcD = apply(read(SYSTEM_PROMPT_SRC), SYSTEM_PROMPT_D, SYSTEM_PROMPT_SRC);
const systemPromptD = nestUnderHowToAnswer(systemPromptSrcD);
const systemPromptE1 = nestUnderHowToAnswer(apply(systemPromptSrcD, SYSTEM_PROMPT_E1, "system prompt (E1)"));
const systemPromptE2 = nestUnderHowToAnswer(
  apply(apply(systemPromptSrcD, SYSTEM_PROMPT_E1, "system prompt (E1)"), SYSTEM_PROMPT_E2, "system prompt (E2)"),
);
const systemPromptE3 = nestUnderHowToAnswer(
  apply(
    apply(apply(systemPromptSrcD, SYSTEM_PROMPT_E1, "system prompt (E1)"), SYSTEM_PROMPT_E2, "system prompt (E2)"),
    SYSTEM_PROMPT_E3,
    "system prompt (E3)",
  ),
);
const widgetD = {
  ...widgetB,
  howToAnswerOverride: `${systemPromptD}\n\n### Answering rules\n\n${widgetB.howToAnswerOverride.trim()}`,
};
variants.push({
  id: "D",
  guidelines: guidelinesB,
  examples: examplesB,
  widget: JSON.stringify(widgetD, null, 2) + "\n",
  kb: live.kb,
  edits: [...GUIDELINES_B, ...EXAMPLES_B, ...OVERRIDE_B, ...SYSTEM_PROMPT_D],
});

const widgetE1 = {
  ...widgetB,
  howToAnswerOverride: `${systemPromptE1}\n\n### Answering rules\n\n${widgetB.howToAnswerOverride.trim()}`,
};
variants.push({
  id: "E1",
  guidelines: guidelinesB,
  examples: examplesB,
  widget: JSON.stringify(widgetE1, null, 2) + "\n",
  kb: live.kb,
  edits: [...GUIDELINES_B, ...EXAMPLES_B, ...OVERRIDE_B, ...SYSTEM_PROMPT_D, ...SYSTEM_PROMPT_E1],
});

const widgetE2 = {
  ...widgetB,
  howToAnswerOverride: `${systemPromptE2}\n\n### Answering rules\n\n${widgetB.howToAnswerOverride.trim()}`,
};
variants.push({
  id: "E2",
  guidelines: guidelinesB,
  examples: examplesB,
  widget: JSON.stringify(widgetE2, null, 2) + "\n",
  kb: live.kb,
  edits: [...GUIDELINES_B, ...EXAMPLES_B, ...OVERRIDE_B, ...SYSTEM_PROMPT_D, ...SYSTEM_PROMPT_E1, ...SYSTEM_PROMPT_E2],
});

// ------------------------------------------------------------------ E5: E2 + two targeted guideline edits (round 4 review)

const GUIDELINES_E5: Edit[] = [
  {
    id: "G8",
    from: "Where admitted paper is needed, we can place coverage with partner carriers rated A- (Excellent) or better by AM Best.",
    to:
      "Where admitted paper is needed, we can place coverage with partner carriers rated A- (Excellent) or better by AM Best.\n" +
      "- A customer's rating requirement (for example \"A- or better by AM Best\") doesn't tell us which carrier applies. Don't say it \"means\" partner-carrier placement, and don't say TRRG is or isn't rated. " +
      "Say we can't confirm whether TRRG holds an AM Best rating, that where admitted paper or a rated carrier is required we can place with partner carriers rated A- or better depending on state, line and risk, and that our specialists confirm what meets a particular contract.\n" +
      "- \"Most risk retention groups aren't rated by AM Best\" and \"the absence of a rating isn't a measure of financial condition\" are general statements. Never turn them into a statement about TRRG, in any reply of the conversation: don't say TRRG \"isn't rated\", \"is unrated\", or that there is \"no rating to lean on\". Keep saying we can't confirm whether TRRG holds one.",
    why: "Round 4 judge: S1_r1 stated a rating requirement forces partner-carrier placement; T9b said TRRG 'isn't rated'. Gives the model the answer to use instead of another prohibition.",
  },
  {
    id: "G9",
    from: "- A customer's rating requirement",
    to:
      "- When you say which product fits a type of visitor, keep that product's scope and say the application or underwriting settles eligibility. Our CGL is part of our startup packages for technology companies; don't call it \"the fit\" for tenants or businesses generally.\n" +
      "- A customer's rating requirement",
    why: "Round 3 judge S10_r2: 'If you're a tenant... our CGL is the fit' dropped the 'application settles eligibility' qualifier that the control kept.",
  },
  {
    id: "G10",
    from: "wish them well. Say it as what we focus on and publish,",
    to: "wish them well. Say it in this form: \"We focus on business insurance and don't list renters coverage, so this chat can't help with that.\" Say it as what we focus on and publish,",
    why: "Round 4 S8: all three E2 runs drifted to 'outside what we focus on / we cover businesses, not personal policies', which sounds more categorical than the guideline intends. Pins the wording.",
  },
];

const widgetE3 = { ...widgetB, howToAnswerOverride: `${systemPromptE3}\n\n### Answering rules\n\n${widgetB.howToAnswerOverride.trim()}` };
variants.push({
  id: "E3",
  guidelines: guidelinesB,
  examples: examplesB,
  widget: JSON.stringify(widgetE3, null, 2) + "\n",
  kb: live.kb,
  edits: [...GUIDELINES_B, ...EXAMPLES_B, ...OVERRIDE_B, ...SYSTEM_PROMPT_D, ...SYSTEM_PROMPT_E1, ...SYSTEM_PROMPT_E2, ...SYSTEM_PROMPT_E3],
});
variants.push({
  id: "E4",
  guidelines: apply(guidelinesB, GUIDELINES_C, "guidelines.md (E4)"),
  examples: examplesB,
  widget: JSON.stringify(widgetE2, null, 2) + "\n",
  kb: stripKbHeaderMeta(read(PKG_KB.C2)),
  edits: [...GUIDELINES_B, ...EXAMPLES_B, ...OVERRIDE_B, ...SYSTEM_PROMPT_D, ...SYSTEM_PROMPT_E1, ...SYSTEM_PROMPT_E2, ...GUIDELINES_C],
});

variants.push({
  id: "E5",
  guidelines: apply(guidelinesB, GUIDELINES_E5, "guidelines.md (E5)"),
  examples: examplesB,
  widget: JSON.stringify(widgetE2, null, 2) + "\n",
  kb: live.kb,
  edits: [...GUIDELINES_B, ...EXAMPLES_B, ...OVERRIDE_B, ...SYSTEM_PROMPT_D, ...SYSTEM_PROMPT_E1, ...SYSTEM_PROMPT_E2, ...GUIDELINES_E5],
});

// ------------------------------------------------------------------ E6: E5 + Exactly-meta edits (2026-11-09, Mitch/Deb draft 3)
// Pairs with the shared Exactly section rewrite in src/lib/prompt.ts (exactlyKnowledge). Guidelines only.

const GUIDELINES_E6: Edit[] = [
  {
    id: "E6-built-from-plain",
    from: "The visitor has already seen this on the first screen; do not repeat it unless asked directly what the assistant is built from or what it's trained on — then quote it exactly, word for word:",
    to: "The visitor has already seen this on the first screen. If asked what the assistant is built from or where its information comes from, answer in plain words: it was built from Corgi's public website and selected public sources. Do not claim it has caught everything on the site, and do not say everything it knows is public. Do not recite the disclosure for that question. Quote it exactly, word for word, only if the visitor asks about the disclaimer itself:",
    why: "Draft 3 B9: a straightforward question should get a straightforward answer, not the full disclosure.",
  },
  {
    id: "E6-mirror-allowed",
    from: "Never say \"simulated,\" \"demo,\" or \"mirror,\"",
    to: "Never say \"simulated\" or \"demo,\"",
    why: "Matt lifted the ban on 'mirror' (2026-11-09); draft 3 B2/B3 use it.",
  },
  {
    id: "E6-exactly-naming",
    from: "when what we have doesn't settle a question, you may say this version works from publicly available information and that in production the team would confirm it.",
    to: "when what we have doesn't settle a question, you may say this version works from publicly available information and that in production the team would confirm it.\n\nIn answers about Exactly or ExactlyChat, make clear which company is meant. Name Exactly wherever \"we\" could be read as Corgi, and call the visitor's company \"you\".",
    why: "Draft 3 'Corgi configuration' line; A-vs-E5 control showed E5 turning Exactly into 'we/us'.",
  },
];

variants.push({
  id: "E6",
  guidelines: apply(apply(guidelinesB, GUIDELINES_E5, "guidelines.md (E5)"), GUIDELINES_E6, "guidelines.md (E6)"),
  examples: examplesB,
  widget: JSON.stringify(widgetE2, null, 2) + "\n",
  kb: live.kb,
  edits: [...GUIDELINES_B, ...EXAMPLES_B, ...OVERRIDE_B, ...SYSTEM_PROMPT_D, ...SYSTEM_PROMPT_E1, ...SYSTEM_PROMPT_E2, ...GUIDELINES_E5, ...GUIDELINES_E6],
});

// ------------------------------------------------------------------ E7: E6 + shared answer-first / question-stacking rule (2026-11-12)
const GUIDELINES_E7: Edit[] = [
  { id: "SHARED-ask-only-when-it-helps", from: `- **First replies.** Keep the first reply to a simple or exploratory question short, and let the visitor lead from there.`, to: `- **First replies.** Keep the first reply to a simple or exploratory question short, and let the visitor lead from there.\n- **Ask only when it helps.** Lead with the answer to what was asked. Ask a question only when you sense the visitor wants more, is unsure, or seems confused, and the answer would let you help them better. Never ask a question just to keep the conversation going or to seem engaged or helpful, never ask before answering a visitor who wants an answer or said they don't want questions, and never put more than one question in a reply. When the answer is complete and nothing suggests the visitor wants more, stop. Match the visitor's pace: a short or one-fact question gets a short answer with at most one useful detail, and a terse visitor gets a terse reply. Don't list options, capabilities or background nobody asked about.`, why: "Shared universal rule (Matt, 2026-11-12): judge pass found questions/pacing the weakest dimensions for both bots; Matt: ask only if the visitor seems to want more, unsure or confused, never just to seem helpful." },
];
variants.push({
  id: "E7",
  guidelines: apply(apply(apply(guidelinesB, GUIDELINES_E5, "guidelines.md (E5)"), GUIDELINES_E6, "guidelines.md (E6)"), GUIDELINES_E7, "guidelines.md (E7)"),
  examples: examplesB,
  widget: JSON.stringify(widgetE2, null, 2) + "\n",
  kb: live.kb,
  edits: [...GUIDELINES_B, ...EXAMPLES_B, ...OVERRIDE_B, ...SYSTEM_PROMPT_D, ...SYSTEM_PROMPT_E1, ...SYSTEM_PROMPT_E2, ...GUIDELINES_E5, ...GUIDELINES_E6, ...GUIDELINES_E7],
});

const manifest: Record<string, unknown> = {
  note: "Generated by evals/build-variants.ts. Do not edit by hand; change the script and rebuild.",
  sources: { liveDir: LIVE_DIR, liveKb: LIVE_KB, packageKbs: PKG_KB, systemPrompt: { path: SYSTEM_PROMPT_SRC, sha256_16: sha(read(SYSTEM_PROMPT_SRC)) } },
  variants: {} as Record<string, unknown>,
};
for (const v of variants) {
  const dir = join(outDir, v.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "guidelines.md"), v.guidelines);
  writeFileSync(join(dir, "qa-samples.md"), v.examples);
  writeFileSync(join(dir, "widget.json"), v.widget);
  writeFileSync(join(dir, "kb.md"), v.kb);
  (manifest.variants as Record<string, unknown>)[v.id] = {
    sha256_16: { guidelines: sha(v.guidelines), examples: sha(v.examples), widget: sha(v.widget), kb: sha(v.kb) },
    edits: v.edits.map(({ id, why }) => ({ id, why })),
  };
}
writeFileSync(join(outDir, "MANIFEST.json"), JSON.stringify(manifest, null, 1) + "\n");
copyFileSync(join(LIVE_DIR, "widget.json"), join(outDir, "A", "widget.json"));
console.log(`built ${variants.map((v) => v.id).join(", ")} in ${outDir} (${GUIDELINES_B.length + EXAMPLES_B.length + OVERRIDE_B.length} prompt edits in B, ${GUIDELINES_C.length} more for C)`);
