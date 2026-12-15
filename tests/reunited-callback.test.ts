import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// EXA-65: the Reunited v2 guidelines used to forbid taking a callback number
// ("never route a visitor to a call"), so the concierge refused and pointed to
// email or the Contact page. These checks pin the committed wording.
const guidelines = readFileSync("client-config/reunited-v2/guidelines.md", "utf8");

test("no-call rule stays in force: never tell visitors to call, answer first", () => {
  assert.match(guidelines, /Never route visitors to a phone call/);
  assert.match(guidelines, /never tell a visitor to call us/i);
  assert.match(guidelines, /never offer a phone number as the way to get help/);
  assert.match(guidelines, /Always try to answer the question yourself/);
});

test("callback is a narrow exception, not an escape hatch", () => {
  const section = guidelines.split("## Callback requests")[1]?.split("\n## ")[0] ?? "";
  assert.match(section, /narrow exception/);
  assert.match(section, /only when the visitor themselves asks/);
  assert.match(section, /Never raise a callback yourself/);
  assert.match(section, /never suggest one as a substitute for answering/);
});

test("guidelines tell the bot to collect name and number and say the team will call", () => {
  const section = guidelines.split("## Callback requests")[1]?.split("\n## ")[0] ?? "";
  assert.match(section, /name and the best phone number/);
  assert.match(section, /confirm them back/);
  assert.match(section, /our team will call you on that number/);
  assert.match(section, /never state a day or time/i);
});

test("guidelines still never invent a company phone number", () => {
  assert.match(guidelines, /never invent one/);
  assert.match(guidelines, /never invent a company number/);
});
