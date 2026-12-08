import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Conversation } from "./types";

type RunnerTranscript = {
  meta: {
    script: string;
    run: number;
    http_log?: { latency_s?: number; id_headers?: Record<string, string> }[];
  };
  turns: { role: string; text: string }[];
};

const CHIP_PREFIX = "[[chip]]";

/** Load scripted_runner.py transcripts (`<script>_r<N>_transcript.json`) from a directory. */
export function loadConversations(dir: string): Conversation[] {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith("_transcript.json"))
    .sort();
  return files.map((f) => {
    const t = JSON.parse(readFileSync(join(dir, f), "utf8")) as RunnerTranscript;
    const log = t.meta.http_log ?? [];
    // The filename is authoritative: a rerun of one conversation (T9a_r2, 2026-11-03) was copied in
    // from a separate run whose own metadata says run 1.
    const [, scenario, run] = f.match(/^(.+)_r(\d+)_transcript\.json$/) ?? [];
    return {
      id: `${scenario}_r${run}`,
      scenario,
      run: Number(run),
      openingBubbles: t.turns.filter((x) => x.role === "Assistant [opening]").map((x) => x.text),
      visitor: t.turns.filter((x) => x.role === "Visitor").map((x) => x.text.replace(CHIP_PREFIX, "")),
      bot: t.turns.filter((x) => x.role === "Assistant").map((x) => x.text),
      headers: log.map((l) => l.id_headers ?? {}),
      latencySecs: log.map((l) => l.latency_s ?? 0),
    };
  });
}
