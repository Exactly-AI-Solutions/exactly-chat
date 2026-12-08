import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fillBookingSlots, upcomingBookingSlots } from "../src/lib/booking-slots";
import { buildSystemPromptParts } from "../src/lib/prompt";

test("slots are the next three business days after today, skipping weekends", () => {
  // Friday 2026-12-04 -> Mon, Tue, Wed
  assert.deepEqual(upcomingBookingSlots("2026-12-04"), [
    "**Monday, December 7th at 10:00 AM ET**",
    "**Tuesday, December 8th at 2:00 PM ET**",
    "**Wednesday, December 9th at 11:00 AM ET**",
  ]);
});

test("ordinals and month rollover", () => {
  const slots = upcomingBookingSlots("2026-12-30");
  assert.match(slots[0], /Thursday, December 31st/);
  assert.match(slots[1], /Friday, January 1st/);
  assert.match(slots[2], /Monday, January 4th/);
});

test("guidelines without the placeholder are untouched", () => {
  assert.equal(fillBookingSlots("no slots here", "2026-12-08"), "no slots here");
});

// EXA-23: the live Reunited prompt offered Nov 17-19 fixed dates in December.
test("Reunited v2 prompt never offers a date on or before today", () => {
  const guidelines = readFileSync("client-config/reunited-v2/guidelines.md", "utf8");
  const today = "2026-12-08";
  const { stable } = buildSystemPromptParts({
    clientName: "Reunited Clothing",
    guidelines,
    qaSamples: "",
    context: "",
    today,
  });
  assert.ok(!stable.includes("{{BOOKING_SLOTS}}"));
  assert.ok(!/November 1[789]th/.test(stable));
  assert.ok(stable.includes("**Wednesday, December 9th at 10:00 AM ET**"));
});
