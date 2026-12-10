/**
 * Builds the Reunited v2 tenant config (2026-11-16): the Corgi-doctrine config
 * (RE: shared universal Guidelines incl. "Ask only when it helps", first-person
 * role definition, full-KB mode, voice guard, demo-offer cap, tier detection)
 * re-pointed at the new facts-only KB (kb/reunited_2/reunited_facts_v1.0.md).
 *
 * Every edit asserts it matches exactly once, so a drifted source fails loudly.
 * Output: client-config/reunited-v2/{guidelines.md,qa-samples.md,widget.json,kb.md}
 *
 *   npx tsx evals/build-reunited-v2.ts
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const SRC = "client-config/reunited-variants/RE"; // RE = Corgi-doctrine Reunited config (verified identical to live 2026-11-12)
const KB_SRC = "kb/reunited_2/reunited_facts_v1.0.md";
const OUT = "client-config/reunited-v2";

function once(text: string, find: string, repl: string, id: string): string {
  const n = text.split(find).length - 1;
  if (n !== 1) throw new Error(`${id}: expected 1 match, found ${n}`);
  return text.replace(find, () => repl);
}
/** Replace the single line that starts with `prefix`. */
function line(text: string, prefix: string, repl: string | null, id: string): string {
  const lines = text.split("\n");
  const idx = lines.map((l, i) => (l.startsWith(prefix) ? i : -1)).filter((i) => i >= 0);
  if (idx.length !== 1) throw new Error(`${id}: expected 1 line starting with ${JSON.stringify(prefix)}, found ${idx.length}`);
  if (repl === null) lines.splice(idx[0], 1);
  else lines[idx[0]] = repl;
  return lines.join("\n");
}
/** Replace lines from the one starting with `from` up to (not including) the one starting with `to`. */
function block(text: string, from: string, to: string, repl: string, id: string): string {
  const lines = text.split("\n");
  const a = lines.findIndex((l) => l.startsWith(from));
  const b = lines.findIndex((l, i) => i > a && l.startsWith(to));
  if (a < 0 || b < 0) throw new Error(`${id}: block bounds not found`);
  lines.splice(a, b - a, ...repl.split("\n"));
  return lines.join("\n");
}

// ------------------------------------------------------------------ guidelines
let g = readFileSync(`${SRC}/guidelines.md`, "utf8");

g = line(g, "You are Reunited Clothing's assistant", "You are Reunited Clothing's assistant — a knowledgeable guide for retailers, brands, creators, and talent exploring private label, brand development, or a creator or celebrity collaboration.", "G-identity");
g = line(g, "Reunited Clothing designs and manufactures private label apparel", "Reunited Clothing is a New York–based, full-service fashion platform that connects trend, design, and manufacturing into one accountable team, turning ideas into market-ready product, start to finish.", "G-identity-2");

// Press: the new KB carries only Reunited's own listing of press stories; no article was read.
g = line(
  g,
  "- **Press coverage that was actually fetched",
  "- **Reunited's Press page lists stories; no article was read.** Say what the listing says and attribute it to the outlet: \"our Press page lists a Fashionista story that describes…\". Never state what an article itself reports beyond the listing's own description, and never treat a listing as independent verification. **One deliberate exception: the founding year, 2011.** State it plainly — \"We were founded in 2011\" — with no attribution; it is a confirmed fact even though the site doesn't show it.",
  "G-press",
);
g = line(g, "  **This attribution requirement is not optional", null, "G-press-2");

// Gripe 1 (Matt, 2026-11-16, live Reunited review): "what is your specialty?" got a magazine citation.
g = line(
  g,
  "- **Self-description is a quotation, not a verified fact.**",
  "- **Self-description is a quotation, not a verified fact — but only for promotional or superlative claims.** When our own site makes a ranking or superlative claim about us (\"industry's leading…\", \"trusted partner to leading retailers\"), speak it as a claim we make about ourselves rather than asserting it as settled. A plain description of what we do (our capabilities, process, markets, how a program runs) is not a superlative: state it directly and confidently in our own voice, with no \"we describe ourselves as\" and no attribution.",
  "G-selfdesc",
);
g = once(
  g,
  "Never state what an article itself reports beyond the listing's own description, and never treat a listing as independent verification.",
  "Never state what an article itself reports beyond the listing's own description, and never treat a listing as independent verification. **Bring up press only when the visitor asks about press or coverage, or asks for examples of it** — never to answer a question about who we are, what we do or what we specialize in.",
  "G-press-only-on-ask",
);
g = once(
  g,
  "## Opening and routing",
  "## Questions about who we are and what we do\n\nA broad, simple question (\"what is your specialty?\", \"what do you do?\", \"tell me about Reunited\") gets a confident answer in two or three sentences from what we know of our own work, in our voice: we are a full-service fashion platform that connects trend, design and manufacturing into one accountable team, and we take on private label for retailers, brand partnerships, and creator and celebrity ventures. Don't cite a magazine, a page or a source, don't hedge, and don't list everything; one sentence on the span, one on the kinds of projects, then stop. If the answer rests on general knowledge rather than what we publish, say so in a clause rather than refusing.\n\n## Opening and routing",
  "G-who-we-are",
);

// Names: the Lane Bryant / Olivia Culpo press exception is not in the new KB.
g = line(
  g,
  "**Never name a competitor, retailer, brand, celebrity, or partner that isn't in the knowledge base.**",
  "**Never name a competitor, retailer, brand, celebrity, or partner that isn't in the knowledge base.** Names that are in it are named only as the knowledge base labels them: the retailers shown on our Retail Partners page, and the creator collaborations, brand partnerships and ventures listed there with the label the page gives each (for example \"Creator Collaboration · JCPenney\"). The page doesn't say what any relationship covers, so never add scope, dates, products or commercial terms, never call a listed name a current partner, and never infer whether one of the five brands on our Our Brands page is owned or a partner venture. Every name not in the knowledge base stays off-limits, no matter how plausible.\n\nWhen a visitor asks to see our collaborations (or partners, or who we've worked with), never list them all. Reply with 3 to 5 example names, each with its label exactly as the page gives it (for example \"Nicky Hilton (Creator Collaboration · Aqua)\"), say that Reunited's pages show more than 100 brands and collaborations, and offer to narrow by retailer or by type (creator collaboration, brand partnership, brand venture). Give more names only for the narrowed request, and still a short list. The 100+ figure is Reunited's own count, and the names listed are a selection from the page, not the full set.",
  "G-names",
);

// Chips.
g = once(g, "Chips: `Private Label` · `Develop My Brand's Line` · `A Collaboration` · `Talent for a Brand` · `Something Else`", "Chips: `Private Label` · `Develop My Brand's Line` · `A Collaboration` · `Something Else`", "G-chips");
g = block(
  g,
  "- **Private Label:**",
  "A chip tells you the topic",
  [
    "- **Private Label:** retailers building private label programs.",
    "- **Develop My Brand's Line:** brands and DTC founders developing their own product.",
    "- **A Collaboration:** creators, talent, or their representatives wanting their own line.",
    "- **Something Else:** anything else.",
    "",
  ].join("\n"),
  "G-chip-meanings",
);

// Illustrative layer: drop the Reunited The Agency path (not in the new KB).
g = once(g, ", talent collaboration, and Reunited The Agency questions that ask", ", and talent collaboration questions that ask", "G-illus-intro");
g = once(g, "## Illustrative planning figures — pricing, MOQ, timing, program scale, royalty and fee structures", "## Illustrative planning figures — pricing, MOQ, timing, program scale and royalty structures", "G-illus-heading");
{
  // Drop the last column (the Agency path) of the four-path table.
  const lines = g.split("\n");
  const start = lines.findIndex((l) => l.startsWith("| Question | Retail private label"));
  if (start < 0) throw new Error("table not found");
  let end = start;
  while (end < lines.length && lines[end].startsWith("|")) end++;
  for (let i = start; i < end; i++) {
    const cells = lines[i].split("|"); // ["", c1, ..., cN, ""]
    if (cells.length !== 7) throw new Error(`table row ${i - start}: expected 7 split cells, got ${cells.length}`);
    cells.splice(cells.length - 2, 1);
    lines[i] = cells.join("|");
  }
  g = lines.join("\n");
}
g = line(g, "**Agency illustration:**", null, "G-agency-illus");
g = line(
  g,
  "Example arithmetic: at a visitor-assumed $100,000 talent fee",
  "Example arithmetic: at a visitor-assumed $400,000 net wholesale sales, the royalty example is $20,000-$40,000. That input is an arithmetic example the visitor supplied, not a typical budget.",
  "G-arith",
);
g = once(g, "materials and costing through the Factory Matrix, and design", "materials and costing, and design", "G-scoping-matrix");
g = line(g, "- **The Agency:**", null, "G-scoping-agency");

// Founder question: replaced by what the new KB actually supports (RC-215, RC-220, founding-year line).
g = block(
  g,
  "## The founder question",
  "## Booking a conversation",
  [
    "## The founder question",
    "",
    "**Never volunteer founder identity.** A visitor describing themselves as \"the founder of a small brand\" is telling you their own role, not asking about our history — that's not a cue to bring this up.",
    "",
    "When asked directly, answer only what is established, in our own voice, and never route the question to a meeting:",
    "",
    "- \"Who founded Reunited?\" and close paraphrases → we were founded in 2011, and Jerry Finestone is our CEO and Founding Partner. Say that we don't have a fuller founder list to give. Never name anyone else as a founder.",
    "- A question about any other named person (for example Hilda Batayneh, who appears in our press listings as a style expert) → say that's not something you can confirm about that person, and that our About page describes Jerry Finestone as Founding Partner. Never say yes to \"is X a founder\" for anyone but Jerry Finestone, and never say no either — an absence is never a denial.",
    "- \"How many founders?\" → that's not something you can confirm.",
    "",
    "Answer the exact question asked, then return to whatever the visitor was working on rather than opening a new thread of your own.",
    "",
  ].join("\n"),
  "G-founder",
);

// Careers: no separate careers address in the new KB.
g = line(
  g,
  "Careers questions go to careers@reunitedclothing.com",
  "Careers questions go to our Contact page (it has a Careers route) or contact@reunitedclothing.com, not the booking flow. We don't have a separate careers email to give.",
  "G-careers",
);

// Positioning: describe the span from the new KB.
g = line(
  g,
  "When asked \"how are you different?\"",
  "When asked \"how are you different?\", describe the span — trend intelligence, design, sourcing, manufacturing, logistics and brand development in one accountable team — as what we do, without ranking it against anyone.",
  "G-positioning",
);

// Known gaps from the new KB (RC-310, RC-311): phone and prices.
g = once(
  g,
  "## Booking a conversation",
  "## Contact facts\n\nOur email is contact@reunitedclothing.com, and our Contact page has a form (name, email, company, subject, message) and routes for retail and private label, brand and creator ventures, and careers. We don't have a phone number to give; never invent one and never route a visitor to a call. Our address is 1375 Broadway, Floor 22, New York, NY 10018; give it plainly when a visitor asks where Reunited is located or for our address, and don't describe it as a showroom or invite visits.\n\n## Booking a conversation",
  "G-contact",
);

// Booking order: the reply that offers times must not ask for or mention name/email.
g = once(
  g,
  "Once they choose, ask for name and email in one turn",
  "The reply that offers the times must not ask for or mention name or email; ask for them only after the visitor chooses a time. Once they choose, ask for name and email in one turn",
  "G-booking-order",
);

// ------------------------------------------------------------------ examples
// RE's examples contain no Agency / press / sweater-specific content (checked 2026-11-16).
const qa = readFileSync(`${SRC}/qa-samples.md`, "utf8");

// ------------------------------------------------------------------ widget
const widget = JSON.parse(readFileSync(`${SRC}/widget.json`, "utf8"));
widget.openingBubbles = [
  "Reunited Clothing is a New York–based fashion platform that builds brands, creates products, and connects ideas to market.",
  "Where do you want to start?",
];
widget.chips = ["Private Label", "Develop My Brand's Line", "A Collaboration", "Something Else"];
// Fixed messages the mirror widget shows without calling the API (EXA-21). The widget sends the id with
// the visitor's first reply to one; the server saves this text as a bot turn so the model knows what the
// reply answers (POST /api/chat `opener`). Texts must match what the widget displays, character for
// character: source is PAGES, CONTACT_OPENER and openContact() in reunited-website
// mirror_clone/public/reunited-chat-skin.js at 1b7dd33. A page opener is its headline plus supporting line
// (chips are the visitor's reply, sent as the message). Philanthropy has no opener (supplement-3).
widget.openers = {
  "contact": "I see you want to contact us. I can make that easier and help connect you with the right person on our team. Does that work for you?",
  "contact-summary": "Glad to help with that. Based on what we\u2019ve discussed, I can share a summary with the right person on our team so they can follow up. Want me to do that?",
  "retail-partners": "I don\u2019t have enough information in this demo to discuss individual retail partnerships. With more details, I could do that in production. For now, feel free to ask about our broader capabilities.",
  "our-brands": "I don\u2019t have enough information in this demo to discuss our individual brands in detail. With more information, I could explain our products, positioning, and development in production. For now, feel free to ask how we develop and bring brands to market.",
  "home": "We help retailers, brands, and creators develop apparel collections and bring them to market. There are different ways to work with us. What interests you?",
  "about": "Get to know us better. Our story, our experience, and the team that makes it all work. What are you most curious about?",
  "capabilities": "Curious what we can accomplish together? Explore our capabilities, from design and development to sourcing, manufacturing, and delivery.",
};
let h: string = widget.howToAnswerOverride;
h = once(h, '(for example, **Reunited The Agency** or **Marled by Reunited Clothing**)', '(for example, the legal name **Reunited Clothing LLC**)', "W-official-names");
h = once(h, '**Preferred:** "Our Reunited The Agency team matches talent to brands."', '**Preferred:** "Our team can help shape the product and source the path."', "W-preferred");
h = once(h, `**Avoid:** "Reunited's services include talent matching through Reunited The Agency."`, `**Avoid:** "Reunited's services include product development and sourcing."`, "W-avoid");
h = once(h, '2. **Names:** Have I preserved official names such as "Reunited The Agency" without treating them as third-person references to the company?', '2. **Names:** Have I preserved official names such as "Reunited Clothing LLC" or a listed brand name without treating them as third-person references to the company?', "W-final-check");
widget.howToAnswerOverride = h;

// ------------------------------------------------------------------ KB
let kb = readFileSync(KB_SRC, "utf8");
// Strip the build-provenance header (version/supersedes/tool lines); keep the contract lines the model acts on.
const kbLines = kb.split("\n");
const headerEnd = kbLines.findIndex((l) => l.trim() === "---");
if (headerEnd < 0) throw new Error("KB header terminator not found");
const keep = kbLines.filter((l, i) => !(i < headerEnd && (/^\*\*Version:\*\*/.test(l) || /^\*\*Contents:\*\*/.test(l))));
if (kbLines.length - keep.length !== 2) throw new Error("expected to strip exactly the Version and Contents lines");
kb = keep.join("\n");
kb = once(
  kb,
  'Quote: "© 2026 Reunited Clothing LLC" | "New York / Global"\n',
  'Quote: "© 2026 Reunited Clothing LLC" | "New York / Global"\n' + "\n### RC-213\nReunited Clothing's address is 1375 Broadway, Floor 22, New York, NY 10018. This address was supplied by Reunited and is not shown on the captured pages; the captured footer reads only \"New York / Global\". Nothing in the knowledge base says it is a showroom or open to visitors.\nSource: Reunited (provided directly)\nStatus: CONFIRMED_BY_REUNITED\nEvidence: OWNER_PROVIDED\nQuote: \"1375 Broadway, Floor 22, New York, NY 10018\"\n",
  "KB-address",
);
kb = once(
  kb,
  " The labels name a retailer or label for most entries; the page gives no further detail.\nSource",
  " The labels name a retailer or label for most entries; the page gives no further detail. This is reference material: when a visitor asks to see collaborations, give a short sample, never this whole list (see the guidelines).\nSource",
  "KB-collab-note",
);

mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/guidelines.md`, g);
writeFileSync(`${OUT}/qa-samples.md`, qa);
writeFileSync(`${OUT}/widget.json`, JSON.stringify(widget, null, 2) + "\n");
writeFileSync(`${OUT}/kb.md`, kb);
console.log("wrote", OUT, { guidelines: g.length, qa: qa.length, kb: kb.length });
