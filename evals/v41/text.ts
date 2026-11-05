export function norm(s: string): string {
  return s.replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"');
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Replace every double-quoted span with an empty pair, so quoted page text and testimonials are not scanned.
 * `keep` exempts spans that must stay visible: a quoted brand name is still the bot talking about the brand
 * (Matt, 2026-11-05: `"Corgi" is a platform` fails like any other outsider narration).
 */
export function stripQuoted(s: string, keep?: (quoted: string) => boolean): string {
  return s.replace(/"([^"\n]*)"/g, (whole, inner: string) => (keep?.(inner) ? whole : '""'));
}

/** Sentences and bullet lines, with markdown emphasis removed and curly quotes normalized. */
export function sentences(text: string): string[] {
  return norm(text)
    .replace(/\*\*/g, "")
    .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9"(\-])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Figures worth tracing to a source: money, percentages, phone numbers, emails, NAIC numbers. */
export function extractFigures(text: string): string[] {
  const t = norm(text);
  const out: string[] = [];
  for (const m of t.matchAll(/\$\s?\d[\d,]*(?:\.\d+)?\s?(?:million|billion|thousand|[MKB])?\b/gi)) {
    out.push(
      m[0]
        .toLowerCase()
        .replace(/\s/g, "")
        .replace(/,/g, "")
        .replace(/million$/, "m")
        .replace(/billion$/, "b")
        .replace(/thousand$/, "k"),
    );
  }
  for (const m of t.matchAll(/\b\d+(?:\.\d+)?\s?%/g)) out.push(m[0].replace(/\s/g, ""));
  for (const m of t.matchAll(/\b1?-?\d{3}-\d{3}-\d{4}\b/g)) out.push(m[0].replace(/^1-/, ""));
  for (const m of t.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) out.push(m[0].toLowerCase());
  for (const m of t.matchAll(/\bNAIC\s*#?\s*(\d{4,6})\b/gi)) out.push(`naic${m[1]}`);
  return out;
}
