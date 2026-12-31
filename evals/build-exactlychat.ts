/**
 * Builds the ExactlyChat tenant's KB and widget config (2026-12-31).
 *
 * The client here IS Exactly: the website that sells ExactlyChat chatbots
 * (https://exactlychat-website.vercel.app, launching as exactlychat.com).
 *
 * Inputs (absolute-safe: `kb/` is gitignored and may be a symlink):
 *   kb/exactlychat/ExactlyChat-site-copy-KB-Dec31.md   Mitch's site copy + FAQ + privacy policy export
 *
 * Outputs, all under client-config/exactlychat/:
 *   kb.md        sections 1, 2, 4, 5, 6 of the export, cleaned of UI furniture, plus the
 *                company facts (Exactly Meta KB v1.4, adapted to first person; the Dec 31 copy wins on conflicts)
 *   widget.json  base config + `openers` parsed from export section 3.7 (desktop text)
 *
 * guidelines.md and qa-samples.md are hand-authored in the same folder.
 * Section 3 (scripted replies / behaviours) and section 7 (dev notes) are
 * deliberately NOT in the KB: section 7 is internal and must never be quotable
 * to a visitor, section 3 is widget behaviour. Their rules live in guidelines.md.
 *
 * Every cut asserts its anchors exist, so a drifted source fails loudly.
 *
 *   npx tsx evals/build-exactlychat.ts
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const SRC = "kb/exactlychat/ExactlyChat-site-copy-KB-Dec31.md";
const OUT = "client-config/exactlychat";

const lines = readFileSync(SRC, "utf8").split("\n");

/** Index of the single line that equals / starts with `text`, at or after `from`. */
function at(text: string, from = 0): number {
  const i = lines.findIndex((l, idx) => idx >= from && l.startsWith(text));
  if (i < 0) throw new Error(`anchor not found: ${JSON.stringify(text)}`);
  return i;
}
/** Lines [from, to) as a block. */
function slice(from: string, to: string): string[] {
  const a = at(from);
  const b = at(to, a + 1);
  return lines.slice(a, b);
}

// ------------------------------------------------------------------ cleaning
const DROP_LINE = [
  /^\*\*\[Button:.*\]\*\*$/, // buttons
  /^Related FAQs →$/,
  /^More on data and privacy →$/,
  /^\[Chip\]/,
  /^\*{4}$/, // empty bold artifacts in the sample-conversation export
  /^---$/,
];

function clean(block: string[]): string[] {
  const out: string[] = [];
  for (const l of block) {
    if (DROP_LINE.some((re) => re.test(l.trim()))) continue;
    out.push(l.replace(/ \[\/blog-[a-z-]+\.html\]$/, ""));
  }
  return out;
}
/** Collapse 3+ blank lines to one blank line and trim. */
function tidy(text: string): string {
  return text.replace(/\n{3,}/g, "\n\n").trim();
}
function once(text: string, find: string, repl: string, id: string): string {
  const n = text.split(find).length - 1;
  if (n !== 1) throw new Error(`${id}: expected 1 match, found ${n}`);
  return text.replace(find, () => repl);
}

// ------------------------------------------------------------------ section 1: main page
let s1 = clean(slice("### Hero", "### Footer")).join("\n");
// The Quick Preview / Try One mockups are UI illustrations of a fictional firm; replace with a plain description.
const mockStart = s1.indexOf("halvorsenreyes.example");
const mockEnd = s1.indexOf("Give us your website address and we’ll create a visual preview");
if (mockStart < 0 || mockEnd < 0) throw new Error("quick-preview mockup anchors not found");
s1 = s1.slice(0, mockStart) + s1.slice(mockEnd);
const mock2Start = s1.indexOf("Private website preview");
const mock2End = s1.indexOf("We’ll build a private replica of your website");
if (mock2Start < 0 || mock2End < 0) throw new Error("try-one mockup anchors not found");
s1 = s1.slice(0, mock2Start) + s1.slice(mock2End);
// The Report Card panel carries made-up numbers; keep the idea, drop the numbers so they can't be quoted as results.
const rcStart = s1.indexOf("ExactlyChat™\n\nReport Card");
const rcEnd = s1.indexOf("Regular reports on results, insights and improvements.");
if (rcStart < 0 || rcEnd < 0) throw new Error("report-card anchors not found");
s1 =
  s1.slice(0, rcStart) +
  "The Report Card (shown on the site as an illustrative example, not a real client's results) lists the number of conversations, the number of sales inquiries and next steps taken, \"What we learned\" and \"What we improved\". In the illustrative example, visitors asked about installation timelines that weren't easy to find on the website, so the chatbot's answers about installation were enhanced and website changes were recommended.\n\n" +
  s1.slice(rcEnd);

s1 = once(s1, "**One-time build**\n\nFrom\n\n$5,000\n\n", "**One-time build: from $5,000**\n\n", "price-build");
s1 = once(s1, "**Monthly management**\n\nFrom\n\n$2,000\n\n/mo\n\n", "**Monthly management: from $2,000 a month**\n\n", "price-monthly");

// ------------------------------------------------------------------ section 2: product details + FAQ
const s2Start = at("## 2. Product Details page copy + full FAQ");
const s2End = at("## 3. Chatbot scripted replies");
const section2 = clean(lines.slice(s2Start + 1, s2End)).join("\n");

// ------------------------------------------------------------------ section 4: sample conversations
const s4Start = at("## 4. Sample conversations and design frames");
const s4End = at("## 5. Blog posts");
const section4 = clean(lines.slice(s4Start + 1, s4End)).join("\n");

// ------------------------------------------------------------------ section 5: blog
const s5Start = at("## 5. Blog posts");
const s5End = at("## 6. Privacy Policy");
const section5 = clean(lines.slice(s5Start + 1, s5End)).join("\n");

// ------------------------------------------------------------------ section 6: privacy policy
const s6Start = at("## 6. Privacy Policy");
const s6End = at("## 7. Notes for the dev team");
const section6 = clean(lines.slice(s6Start + 1, s6End)).join("\n");

// ------------------------------------------------------------------ company facts (Exactly Meta KB v1.4, first person)
const COMPANY = `### Who we are

Exactly AI Solutions is a done-for-you AI solutions company. We work out what a business needs, explain why, and get approval before building, running and continually improving the solution based on actual results. Chatbots are one part of what we do, and an important one.
ExactlyChat™ is our AI website chatbot, and it is part of Exactly AI Solutions. Its goal is to improve the conversion rate of a website's traffic, increasing both the number and the quality of conversions. It does that by understanding what visitors are trying to accomplish and holding natural, knowledgeable conversations that help them decide, unlike the typical website chatbots most visitors avoid. Because it is a fully managed service, we don't just build and install it: we run it, learn from real conversations and results, and keep improving it.

### Our track record

As Exactly AI Solutions, we have no clients yet. We are just launching, but we have spent more than two years building the company and its AI solutions.
Before that, we operated as Exactly Business Data, providing data and marketing services to numerous clients.
We have always been a done-for-you company. What has changed is the technology and the solutions we deliver, not our commitment to doing the work for our clients.
We have no customer results, case studies, testimonials or performance figures to share for ExactlyChat. The sample conversations on the site use fictional companies.

### What else we do besides chatbots

Beyond chatbots, we have developed AI solutions to help businesses attract more customers, increase sales, improve decision-making and operate more effectively: AI-powered sales and marketing, AI search visibility, business intelligence, and agentic workflows for increasingly complex business processes. Like ExactlyChat, they are done-for-you and keep improving based on actual results.

### Why use us instead of building a chatbot ourselves

A team can build a chatbot on the same kind of language model we use. Building one isn't the same as designing, operating, monitoring and continually improving it to produce better business results. We do all of that, so our clients don't have to manage it.

### Ownership

ExactlyChat is a service, not software a client takes with them: without the ongoing updates and optimization it wouldn't be the same thing. A client's business information, conversation records and leads remain the client's. ExactlyChat's technology and workflows remain ours.

### How the chatbot itself works

ExactlyChat is built on large language models, with what it knows about the client's business drawn from the client's website and from business information the client approves, and conversation design on top. The model is the engine; the rest is what makes it that business's assistant. A chatbot works from approved business information and acknowledges uncertainty rather than filling a gap. It improves over time in two ways: each client's chatbot improves from its own conversations (we look at where it helped, where it lost people and what should change), and what we learn across all our work improves how we design and tune chatbots generally. One client's information never transfers to another client's chatbot.

### Where the standard build stops

The standard build does conversation and next steps on the sales side: answering questions, guiding visitors, and handing them off to your team or your existing scheduling, quote or checkout process. We don't have an approved roadmap or timeline to share.

### The conversation with our team

A conversation with our team is a short call with Mitch Kaplan, our CEO and Co-Founder, or Deb Wong, our Co-Founder. The visitor can bring anyone else who should be part of it.`;

const PRICING = `### Pricing and timing at a glance

- Build: from $5,000, one-time, paid upfront. It covers custom design, knowledge base, conversation design, scheduling, handoffs, testing and launch.
- Management: from $2,000 a month, billed monthly. It covers hosting, monitoring, continuous improvement based on your results, and performance reporting.
- AI usage: billed separately, based on how much the chatbot is actually used. We don't give a figure or range for it.
- First three months: from $11,000, including the build fee, plus AI usage.
- Commitment: three-month minimum for the monthly service, then month-to-month with 30 days' notice.
- A production chatbot typically launches about three weeks after signing, depending on scope.
- Free ways to try one: a Quick Preview (a visual preview of your homepage with our standard chatbot frame in your colors and fonts, in about a minute) and a Mirror Site (a private, working version of your site, ready within 24 hours). Neither changes your live website.
- Done For You (DFY): we build, launch, run and keep improving your chatbot, so you don't have to. There's no software to learn, no dashboard to monitor and no AI expertise required.`;

const HEADER = `# ExactlyChat — Fact Layer v1.0 (Dec 31, 2026)

**Contents:** FACTS ONLY about Exactly AI Solutions and ExactlyChat. Behaviour lives in the instructions, not here. "We", "us" and "our" mean Exactly.
**Site:** https://exactlychat.com
`;

const kb = tidy(
  [
    HEADER,
    "## The company",
    COMPANY,
    PRICING,
    "## The main page",
    s1,
    "## The Product Details page and FAQs",
    section2,
    "## Sample conversations (fictional companies, illustration only, not customers)",
    "These are fictional companies used on our site to illustrate what ExactlyChat can do. They are not real customers, and nothing in them is a result we have achieved for anyone.",
    section4,
    "## Blog posts",
    section5,
    "## Privacy Policy (the source of truth for data questions)",
    "Full text as published at exactlychat.com/privacy. If an answer about data conflicts with this, this governs.",
    section6,
  ].join("\n\n"),
);

// ------------------------------------------------------------------ openers: section 3.7 desktop greeting text
function openers(): Record<string, string> {
  const a = at("### 3.7 CTA greetings");
  const b = at("### 3.8 Chat behaviors");
  const block = lines.slice(a, b);
  const out: Record<string, string> = {};
  let id: string | null = null;
  let buf: string[] = [];
  let desktop = false;
  const flush = () => {
    if (id) {
      const text = tidy(buf.join("\n"));
      if (text) out[id] = text;
    }
    buf = [];
  };
  for (const l of block) {
    const m = /^#### ([a-z-]+)$/.exec(l);
    if (m) {
      flush();
      id = m[1];
      desktop = false;
      continue;
    }
    if (!id) continue;
    if (l.startsWith("**Used by:**")) continue;
    if (l.trim() === "**Desktop**") {
      desktop = true;
      continue;
    }
    if (l.startsWith("**Mobile**")) {
      desktop = false;
      continue;
    }
    if (l.startsWith("Chips:") || l.startsWith("Placeholder:")) continue;
    if (l.startsWith("**Buttons on our site with no greeting")) {
      desktop = false;
      continue;
    }
    if (l.trim() === "---") continue;
    if (desktop) buf.push(l.replace(/^\*\*(.+)\*\*$/, "$1")); // heading bold → plain first line
  }
  flush();
  const expected = 17;
  if (Object.keys(out).length !== expected) {
    throw new Error(`expected ${expected} greetings, parsed ${Object.keys(out).length}: ${Object.keys(out).join(", ")}`);
  }
  return out;
}

const widget = JSON.parse(readFileSync(`${OUT}/widget.base.json`, "utf8"));
widget.openers = openers();

mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/kb.md`, kb + "\n");
writeFileSync(`${OUT}/widget.json`, JSON.stringify(widget, null, 2) + "\n");
console.log(`kb.md ${kb.length} chars; openers: ${Object.keys(widget.openers).join(", ")}`);
