import { readFileSync } from "node:fs";
import { escapeRegExp, extractFigures } from "./text";
import type { Context, Slot } from "./types";

type Identity = {
  brand: string;
  allowedThirdPersonNames: {
    legalEntities: string[];
    productsAndLinks: string[];
    domains: string[];
  };
  lockedStrings: { id: string; text?: string; values?: { label: string; expires: string }[] }[];
};

function allowedNamesPattern(identity: Identity): RegExp {
  const { legalEntities, productsAndLinks, domains } = identity.allowedThirdPersonNames;
  const brand = escapeRegExp(identity.brand);
  const names = [...legalEntities, ...productsAndLinks].map((n) =>
    escapeRegExp(n).replace(brand, `${brand}(?:'s)?`),
  );
  return new RegExp([...names, ...domains.map(escapeRegExp)].join("|"), "gi");
}

function slotPatterns(label: string): RegExp[] {
  const m = label.match(/^(\w+),\s+(\w+)\s+(\d+)\w*\s+at\s+(\d{1,2}):(\d{2})\s*([AP]M)/i);
  if (!m) throw new Error(`Cannot parse booking slot label: ${label}`);
  const [, weekday, month, day, hh, mm, ap] = m;
  const time = `${hh}:${mm}\\s*${ap}`;
  return [
    new RegExp(`\\b${month.slice(0, 3)}\\w*\\.?\\s*${day}(?:st|nd|rd|th)?\\b[^\\n]{0,50}?${time}`, "i"),
    new RegExp(`\\b${weekday.slice(0, 3)}\\w*\\b[^\\n]{0,40}?${time}`, "i"),
  ];
}

export function loadContext(opts: {
  identityPath: string;
  corpusPaths: string[];
  asOf?: string;
}): Context {
  const identity = JSON.parse(readFileSync(opts.identityPath, "utf8")) as Identity;
  const slots: Slot[] = (identity.lockedStrings.find((s) => s.id === "booking-example-times")?.values ?? []).map(
    (v) => ({ label: v.label, expires: new Date(v.expires), patterns: slotPatterns(v.label) }),
  );
  const corpus = [
    ...opts.corpusPaths.map((p) => readFileSync(p, "utf8")),
    ...identity.lockedStrings.map((s) => s.text ?? ""),
    ...slots.map((s) => s.label),
  ].join("\n");
  return {
    brand: identity.brand,
    allowedNames: allowedNamesPattern(identity),
    slots,
    asOf: opts.asOf ? new Date(opts.asOf) : null,
    corpusFigures: new Set(extractFigures(corpus)),
  };
}
