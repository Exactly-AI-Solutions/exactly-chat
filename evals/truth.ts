/**
 * Shared label helpers for the calibration reports: text normalising, quote location, and the adjudicated
 * voice truth (the reviewers' 16 listed failures plus Matt's rulings).
 */
import { existsSync, readFileSync } from "node:fs";
import { norm } from "./v41/text";

export type Item = { conversation: string; turn: number; text: string };

export type Labels = {
  conversations: { id: string; scenario: string; voiceFails: number; renter: string | null; demo: string | null; chipStrict: string | null; t7: string | null; s18: string | null; total: number }[];
  reviewerVoiceFailures: { conversation: string; quote: string }[];
  mark: {
    softDemoMentions: { conversation: string; turn: number }[];
    staleSlotOffered: { conversation: string; turn: number }[];
    teamAsThirdParty: { conversation: string; turn: number; text: string }[];
  };
};

export type Adjudications = {
  ruledBy: string;
  date: string;
  rulings: { id: number; ruling: "fail" | "pass"; cases: { conversation: string; turn: number; sentence: string }[] }[];
};

export const squash = (s: string): string =>
  norm(s)
    .toLowerCase()
    .replace(/[^a-z0-9$%@ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export const overlaps = (a: string, b: string): boolean => {
  const x = squash(a);
  const y = squash(b);
  return x.length > 0 && y.length > 0 && (x.includes(y.slice(0, 40)) || y.includes(x.slice(0, 40)));
};

/** Locate a quote by the whole quote first: two quotes in one conversation can share a long prefix. 1-based, 0 if absent. */
export const locateTurn = (bot: string[] | undefined, quote: string): number => {
  if (!bot) return 0;
  const q = squash(quote);
  const full = bot.findIndex((r) => squash(r).includes(q));
  return full >= 0 ? full + 1 : bot.findIndex((r) => squash(r).includes(q.slice(0, 40))) + 1;
};

export const sameItem = (x: Item, y: Item): boolean => x.conversation === y.conversation && x.turn === y.turn && overlaps(x.text, y.text);

export function loadLabels(path: string): { labels: Labels; adjudications: Adjudications | null } {
  const labels = JSON.parse(readFileSync(path, "utf8")) as Labels;
  const adjPath = path.replace(/\.json$/, ".adjudications.json");
  return { labels, adjudications: existsSync(adjPath) ? (JSON.parse(readFileSync(adjPath, "utf8")) as Adjudications) : null };
}

/** The reviewers' listed voice failures (located in the transcripts) plus every case Matt ruled a fail. */
export function buildVoiceTruth(labels: Labels, adj: Adjudications | null, bots: Map<string, string[]>): { truth: Item[]; fromReviewers: number } {
  const truth: Item[] = [];
  for (const q of labels.reviewerVoiceFailures) {
    const turn = locateTurn(bots.get(q.conversation), q.quote);
    if (turn > 0) truth.push({ conversation: q.conversation, turn, text: q.quote });
  }
  const fromReviewers = truth.length;
  for (const r of adj?.rulings ?? []) {
    if (r.ruling !== "fail") continue;
    for (const c of r.cases) {
      const item = { conversation: c.conversation, turn: c.turn, text: c.sentence };
      if (!truth.some((t) => sameItem(t, item))) truth.push(item);
    }
  }
  return { truth, fromReviewers };
}
