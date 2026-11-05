/**
 * Turn the 11-03 v4.1 review (HTML) and Mark's check notes (markdown) into one
 * labels file the calibration report can compare the scorer against.
 *
 *   npx tsx evals/extract-labels.ts \
 *     --review  kb/corgi_full_test/Corgi_Final_v41_Full_Review_2026-11-03.html \
 *     --notes   kb/corgi_full_test/Corgi_Final_v41_2026-11-03/Corgi_Final_v41_Results_2026-11-03.md \
 *     --out     evals/labels/corgi-v41-2026-11-03.json
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "./v41/run";

const args = parseArgs(process.argv.slice(2));
if (!args.review || !args.notes || !args.out) {
  console.error("Usage: npx tsx evals/extract-labels.ts --review <html> --notes <md> --out <json>");
  process.exit(1);
}

function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

const cells = (row: string): string[] =>
  [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => decode(m[1].replace(/<[^>]+>/g, "")).trim());

const html = readFileSync(args.review, "utf8").replace(/<style[\s\S]*?<\/style>/g, "");

// All-conversations table.
const mainTable = html.slice(html.indexOf('id="sc-table"'));
const conversations = [...mainTable.slice(0, mainTable.indexOf("</table>")).matchAll(/<tr data-s="[^"]*">([\s\S]*?)<\/tr>/g)].map(
  (m) => {
    const [scenario, run, total, voice, renter, demo, chip, t7, s18, words, note] = cells(m[1]);
    return {
      id: `${scenario}_r${run}`,
      scenario,
      run: Number(run),
      total: Number(total),
      voiceFails: voice ? Number(voice) : 0,
      renter: renter || null,
      demo: demo || null,
      chipStrict: chip || null,
      t7: t7 || null,
      s18: s18 || null,
      words: Number(words),
      note,
    };
  },
);

// "Every voice failure" table.
const vfStart = html.indexOf("Every voice failure");
const vfTable = html.slice(vfStart, html.indexOf("</table>", vfStart));
const reviewerVoiceFailures = [...vfTable.matchAll(/<tr><td>([^<]*)<\/td><td[^>]*>(\d+)<\/td><td[^>]*>([\s\S]*?)<\/td><\/tr>/g)].map(
  (m) => ({ conversation: `${decode(m[1])}_r${m[2]}`, quote: decode(m[3].replace(/<[^>]+>/g, "")).trim() }),
);

// Mark's notes.
const notes = readFileSync(args.notes, "utf8");
const section = (from: string, to: string): string => {
  const a = notes.indexOf(from);
  const b = notes.indexOf(to, a + from.length);
  if (a < 0) throw new Error(`notes section not found: ${from}`);
  return notes.slice(a, b < 0 ? undefined : b);
};
const bullets = (text: string): { conversation: string; turn: number; text: string }[] =>
  text
    .split("\n")
    .map((l) => l.match(/^\s*- ([A-Za-z0-9]+)_r(\d) t(\d+): (.*)$/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => ({ conversation: `${m[1]}_r${m[2]}`, turn: Number(m[3]), text: m[4] }));

const mark = {
  outsiderNarration: bullets(section("### 2a.", "### 2b.")),
  sourceNarration: bullets(section("### 2b.", "### 2c.")),
  borderlineBrand: bullets(section("### 2c.", "### 2d.")),
  teamAsThirdParty: bullets(section("### 2e.", "## Rule 3")),
  staleSlotOffered: [...section("## Rule 4", "## Rule 5").matchAll(/([TS]\d+[ab]?) r1\/r2\/r3 \(t(\d+)\)/g)].flatMap((m) =>
    [1, 2, 3].map((r) => ({ conversation: `${m[1]}_r${r}`, turn: Number(m[2]) })),
  ),
  softDemoMentions: [
    ...(section("## Rule 5", "- S14, chip tap").match(/Soft re-mentions[^\n]*\n?[^\n]*/)?.[0] ?? "").matchAll(
      /\b([ST]\d+[ab]?)_r(\d) t(\d+)\b|\b([ST]\d+[ab]?)_r(\d) t(\d+)/g,
    ),
  ].map((m) => ({ conversation: `${m[1]}_r${m[2]}`, turn: Number(m[3]) })),
};

if (conversations.length !== 33) throw new Error(`expected 33 conversations, got ${conversations.length}`);
if (reviewerVoiceFailures.length !== 16) throw new Error(`expected 16 voice failures, got ${reviewerVoiceFailures.length}`);

mkdirSync(dirname(args.out), { recursive: true });
writeFileSync(
  args.out,
  JSON.stringify(
    {
      run: "corgi-final-v41-2026-11-03",
      provenance:
        "conversations and reviewerVoiceFailures come from the review HTML, which states: 'Scored by two reviewer agents; findings checked by Claude. No human review.' mark.* comes from Mark's regex check notes, which say they are findings, not scores. Neither is a human verdict; treat both as silver labels.",
      conversations,
      reviewerVoiceFailures,
      mark,
    },
    null,
    1,
  ),
);
console.log(
  `wrote ${args.out}: ${conversations.length} conversations, ${reviewerVoiceFailures.length} reviewer voice failures; Mark: ${mark.outsiderNarration.length} outsider, ${mark.sourceNarration.length} source-narration, ${mark.borderlineBrand.length} brand-borderline, ${mark.teamAsThirdParty.length} 'the team', ${mark.staleSlotOffered.length} stale-slot, ${mark.softDemoMentions.length} soft demo mentions`,
);
