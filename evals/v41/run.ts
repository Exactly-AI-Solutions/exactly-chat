import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ALL_CHECKS } from "./checks";
import type { Context, Conversation, Finding, Verdict } from "./types";

export type Scored = { conversation: Conversation; findings: Finding[]; verdict: Verdict };

export function scoreConversation(c: Conversation, ctx: Context): Scored {
  const seen = new Set<string>();
  const findings = ALL_CHECKS.flatMap((check) => check(c, ctx)).filter((f) => {
    const key = `${f.check}|${f.turn}|${f.sentence}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const verdict: Verdict = findings.some((f) => f.severity === "fail")
    ? "FAIL"
    : findings.some((f) => f.severity === "review")
      ? "REVIEW"
      : "CLEAN";
  return { conversation: c, findings, verdict };
}

export function parseArgs(argv: string[]): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) {
      out[argv[i].slice(2)] = "true";
    } else {
      out[argv[i].slice(2)] = next;
      i++;
    }
  }
  return out;
}

export const DEFAULT_CORPUS = [
  "client-config/corgi/guidelines.md",
  "client-config/corgi/qa-samples.md",
  "kb/corgi/v3/Corgi_Runtime_Facts_firstperson_2026-11-02.md",
];

/**
 * Short hash of the scorer's own source (evals/v41/*.ts, run from the repo root). Record it with any
 * results so a score can always be tied to the exact rules that produced it.
 */
export function scorerFingerprint(): string {
  const dir = join(process.cwd(), "evals/v41");
  const h = createHash("sha256");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts")).sort()) h.update(f).update(readFileSync(join(dir, f)));
  return h.digest("hex").slice(0, 12);
}
