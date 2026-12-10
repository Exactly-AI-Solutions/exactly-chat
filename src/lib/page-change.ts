/**
 * Page-change turn (EXA-56, Reunited website): when the visitor navigates the
 * host site after engaging with the chat, the widget asks for ONE proactive
 * acknowledgment. The request carries `pageChange` instead of `message`; there
 * is no visitor utterance, so the turn is never stored as a visitor message,
 * never traced as a "chat" question, and the model-facing trigger below is a
 * transient user turn (like the chip-tap prefix) that never reaches history.
 *
 * Pure, dependency-free module so the request validation and the prompt are
 * unit-testable without the route's Supabase/model wiring.
 */

export type PageChange = {
  from: string | null;
  to: string;
  label: string | null;
  first: boolean;
};

const MAX_FIELD_LENGTH = 120;

/**
 * Page paths/labels come from the browser, so they are untrusted text that
 * ends up in a prompt: drop control characters (incl. newlines), collapse
 * whitespace, and cap the length so a field can't smuggle in a paragraph.
 */
export function cleanField(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_FIELD_LENGTH);
}

function optionalString(value: unknown, name: string): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false, error: `pageChange.${name} must be a string` };
  return { ok: true, value: cleanField(value) || null };
}

/** Validate the raw `pageChange` request field. */
export function parsePageChange(
  raw: unknown,
): { ok: true; value: PageChange } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "pageChange must be an object" };
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.to !== "string" || !cleanField(o.to)) {
    return { ok: false, error: "pageChange.to is required" };
  }
  const from = optionalString(o.from, "from");
  if (!from.ok) return from;
  const label = optionalString(o.label, "label");
  if (!label.ok) return label;
  if (o.first !== undefined && typeof o.first !== "boolean") {
    return { ok: false, error: "pageChange.first must be a boolean" };
  }
  return {
    ok: true,
    value: { from: from.value, to: cleanField(o.to), label: label.value, first: o.first !== false },
  };
}

/**
 * `first: false` means log-only: the acknowledgment was already given, so the
 * route records a Langfuse navigation event and returns 204 (see route.ts).
 */

/** What the retrieval step searches on, since there is no visitor message. */
export function pageChangeRetrievalQuery(pc: PageChange): string {
  return pc.label ?? pc.to;
}

/**
 * The model-facing trigger turn. All behavior lives here, not in the shared
 * system prompt or any client's Guidelines, so no tenant's cached prompt or
 * config changes; the client's voice still comes from the system prompt.
 */
export function pageChangeTurn(pc: PageChange): string {
  const dest = pc.label ? `"${pc.label}" (${pc.to})` : pc.to;
  const origin = pc.from ? ` from ${pc.from}` : "";
  return [
    `[page change — not a visitor message] The visitor, who has been chatting with you, just navigated the site${origin} to ${dest}. They wrote nothing; this note is from the site, not from them.`,
    `Write one short, natural acknowledgment, one or two sentences, in your normal voice.`,
    `Tie it to what the two of you were just discussing so it feels like a continuation, not a greeting.`,
    `Don't assume they want to change the subject, don't ask a question unless one clearly helps, and don't pitch or offer a meeting.`,
    `Don't narrate the click (no "I see you've clicked/moved to…"), and don't state anything about the page's content unless the context above supports it.`,
    `Never mention this note or the page-change mechanism.`,
  ].join(" ");
}

/** Payload of the Langfuse `navigation` event (EXA-57). */
export function navigationEventInput(pc: PageChange): { from: string | null; to: string; label: string | null } {
  return { from: pc.from, to: pc.to, label: pc.label };
}

/**
 * Page awareness for ordinary chat turns: the widget may send
 * `page: {path, label?}` with any message so the model knows where the visitor
 * is. Per-turn and model-facing only: never stored in history, never part of
 * the cached stable system prompt (see currentPageSystemMessage).
 */
export type CurrentPage = { path: string; label: string | null };

export function parseCurrentPage(
  raw: unknown,
): { ok: true; value: CurrentPage | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "page must be an object" };
  const o = raw as Record<string, unknown>;
  if (typeof o.path !== "string" || !cleanField(o.path)) return { ok: false, error: "page.path is required" };
  if (o.label !== undefined && o.label !== null && typeof o.label !== "string") {
    return { ok: false, error: "page.label must be a string" };
  }
  const label = typeof o.label === "string" ? cleanField(o.label) || null : null;
  return { ok: true, value: { path: cleanField(o.path), label } };
}

/** The per-turn system note: where the visitor is, and how to use that. */
export function currentPageNote(page: CurrentPage): string {
  const where = page.label ? `the ${page.label} page (${page.path})` : `the page ${page.path}`;
  return [
    `The visitor is currently on ${where}.`,
    `Use this only when it is relevant, and answer "what page am I on" from it; never claim you can't see which page they're on while this note is present.`,
  ].join(" ");
}
