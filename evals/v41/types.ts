export type Severity = "fail" | "review" | "info";

export type Finding = {
  check: string;
  severity: Severity;
  /** 1-based index of the bot reply (the opening greeting is not a reply); null for conversation-level findings. */
  turn: number | null;
  /** The sentence the finding is about. */
  sentence: string;
  note?: string;
};

export type Conversation = {
  id: string;
  scenario: string;
  run: number;
  openingBubbles: string[];
  /** Visitor turn k is answered by bot reply k. */
  visitor: string[];
  bot: string[];
  headers: Record<string, string>[];
  latencySecs: number[];
};

export type Slot = { label: string; expires: Date; patterns: RegExp[] };

export type Context = {
  brand: string;
  /** Global regex over legitimate third-person names (legal entities, products, domains). */
  allowedNames: RegExp;
  slots: Slot[];
  asOf: Date | null;
  /** Normalized text every figure in a reply must be traceable to (KB, guidelines, examples, locked strings). */
  corpusFigures: Set<string>;
};

export type Check = (c: Conversation, ctx: Context) => Finding[];

/** CLEAN means no deterministic findings. It is not a v4.1 pass: chip-tap, AI-coverage accuracy and demo-offer judgment are not scored here. */
export type Verdict = "FAIL" | "REVIEW" | "CLEAN";
