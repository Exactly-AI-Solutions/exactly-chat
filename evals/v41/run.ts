import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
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

// Variant A is byte-identical to the live Corgi files and, unlike them, is tracked in git, so the scorer
// runs from a clean checkout. build-variants.ts verifies the copy against the live files when it rebuilds.
export const DEFAULT_CORPUS = [
  "client-config/corgi-variants/A/guidelines.md",
  "client-config/corgi-variants/A/qa-samples.md",
  "client-config/corgi-variants/A/kb.md",
];

export const DEFAULT_IDENTITY = "client-config/corgi/spec/identity.json";

/**
 * Short hash of everything that defines the scoring RULES: evals/v41/*.ts, the production voice guard the
 * scorer imports, and the identity file (allowed names, booking-slot expiries). Run from the repo root.
 * Record it with any results so a score can be tied to the exact rules that produced it.
 * The corpus a run is scored against is hashed separately (corpusFingerprint), because it differs per arm.
 */
export function scorerFingerprint(identityPath: string = DEFAULT_IDENTITY): string {
  const dir = join(process.cwd(), "evals/v41");
  const h = createHash("sha256");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts")).sort()) h.update(f).update(readFileSync(join(dir, f)));
  for (const p of ["src/lib/voice-guard.ts", identityPath]) h.update(p).update(readFileSync(resolve(process.cwd(), p)));
  return h.digest("hex").slice(0, 12);
}

/** Short hash of the files figures are traced to (guidelines, examples, KB). */
export function corpusFingerprint(paths: string[]): string {
  const h = createHash("sha256");
  for (const p of paths) h.update(p).update(readFileSync(resolve(process.cwd(), p)));
  return h.digest("hex").slice(0, 12);
}
