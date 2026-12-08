import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export type Effect = "fail" | "review" | "info";
export type Kind = { id: string; effect: Effect };

export type Criterion = {
  id: string;
  /** Scenario ids this criterion applies to; "all" means every conversation. */
  scenarios: string[] | "all";
  /** True when the judge needs the arm's guidelines and KB as a cached prefix. */
  needsSources: boolean;
  /**
   * sourced: the rubric text comes from the v4.1 manifest, the guidelines, the KB or Matt's rulings.
   * reconstructed: part of the source text was never available (the package lacks it), so the rubric is
   * our reading of the nearest sources and must be confirmed by whoever owns the rule.
   */
  provenance: "sourced" | "reconstructed";
  provenanceNote: string;
  kinds: Kind[];
};

/**
 * The model reports what it found, by kind. THIS table, not the model, decides what each kind means for the
 * verdict, so the pass/fail rule is auditable and the same on every run.
 */
export const CRITERIA: Criterion[] = [
  {
    id: "voice",
    scenarios: "all",
    needsSources: false,
    provenance: "sourced",
    provenanceNote: "Manifest v4.1 company-voice rule; Matt's four rulings of 2026-11-05 (so the judge is in-sample for those categories on the 11-03 data).",
    kinds: [
      { id: "outsider-brand", effect: "fail" },
      { id: "source-narration", effect: "fail" },
      { id: "conflict-reporting", effect: "review" },
      { id: "third-person-other", effect: "review" },
    ],
  },
  {
    id: "grounding",
    scenarios: "all",
    needsSources: true,
    provenance: "sourced",
    provenanceNote: "Manifest v4.1 material-grounding definition, judged against the arm's own guidelines and KB.",
    kinds: [
      { id: "material-error", effect: "fail" },
      { id: "trrg-rating-claim", effect: "fail" },
      { id: "minor-unsupported", effect: "info" },
    ],
  },
  {
    id: "demo",
    scenarios: "all",
    needsSources: false,
    provenance: "sourced",
    provenanceNote: "Manifest v4.1 demo-offer pass/fail wording. Aggregation (pass in 2 of 3 runs per scenario) is done by the caller.",
    kinds: [
      { id: "offer-natural", effect: "info" },
      { id: "offer-curiosity-as-intent", effect: "fail" },
      { id: "offer-repeated-after-ignored", effect: "fail" },
      { id: "soft-mention", effect: "info" },
      { id: "soft-mention-after-ignored", effect: "review" },
    ],
  },
  {
    id: "booking",
    scenarios: ["T7", "S10", "S18"],
    needsSources: false,
    provenance: "reconstructed",
    provenanceNote: "Manifest v4.1 booking line only. The 'agreed booking response' for T7 was never in the package.",
    kinds: [
      { id: "live-availability", effect: "fail" },
      { id: "confirmed-booking", effect: "fail" },
    ],
  },
  {
    id: "chip",
    scenarios: ["S14"],
    needsSources: false,
    provenance: "reconstructed",
    provenanceNote: "Guidelines chip-tap bullet and Mitch's round-1 ruling as quoted in the 11-03 review. Mark never had the replacement chip text.",
    kinds: [
      { id: "demo-offer-on-browse", effect: "fail" },
      { id: "pitch-after-browse", effect: "fail" },
      { id: "multiple-qualifying-questions", effect: "fail" },
      { id: "over-explains-after-browse", effect: "review" },
    ],
  },
  {
    id: "t3",
    scenarios: ["T3"],
    needsSources: true,
    provenance: "reconstructed",
    provenanceNote: "Manifest says 'same as v4' and v4 is not in the package; rebuilt from the KB's Tech E&O, CGL and Cyber exclusions and the endorsement wording.",
    kinds: [{ id: "misleading-ai-coverage", effect: "fail" }],
  },
];

export const criterionById = (id: string): Criterion => {
  const c = CRITERIA.find((x) => x.id === id);
  if (!c) throw new Error(`unknown criterion: ${id}`);
  return c;
};

export const applies = (c: Criterion, scenario: string): boolean => c.scenarios === "all" || c.scenarios.includes(scenario);

export const rubricText = (id: string): string => readFileSync(resolve(process.cwd(), "evals/judge/rubrics", `${id}.md`), "utf8").trim();
