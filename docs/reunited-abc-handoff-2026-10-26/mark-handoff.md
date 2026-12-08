
## C8 and A2 — the follow-up (10 scenarios × 3 runs each, scenarios 3, 4, 5, 11, 14–19)

Deployed 2026-10-27. Code change shipped with it: a fourth per-client override, `exactlyMeetingNote`, replacing the Exactly section's `**The meeting**` heading/intro line — needed for A2's meeting-disambiguation line below. Same pattern as the other three overrides (`howToAnswerOverride`, `exactlyBookingStyle`, `examplesHeading`): defaults to today's behavior everywhere else, including A/B/C/D.

| Config | Client ID | API key |
|---|---|---|
| C8 | `c9e816a4-872a-40e9-84de-93fb8bed1715` | `eck_148e24b475850dfa_45cdgyUo9JZrfmo0LqBcBUNYOruPTdrY` |
| A2 | `42e6d0ab-f0be-4353-8a78-61d744de7817` | `eck_f246c396663f84d9_5o_gJlJAiYW0tEVOL7xOk5NPA9NOZZGI` |

Same endpoint, same request/response shape, same "no `Origin` header" rule as section 1.

**What C8 is**: C's model, KB, runtime settings, and Guidelines, unchanged. Examples cut from 29 to the 8 Mitch selected for conversational range. One correction from what was sent over: the examples file's in-content heading still read `# Example conversations (voice + logic reference)` (carried over from C before C's own heading fix) — corrected to `# Example conversations`, matching C exactly. Diffed against the file you verified: that heading line is the only change. Confirmed via diff, not by eye.

**What A2 is**: tests the new guidance with zero canonicals (`qa_samples` empty, same as A). Not simply A's config relabeled — the Guidelines text itself is updated (situational-guidance wording, the chip-meaning section, MOQ/capacity wording), and the "How to answer" override and the Exactly section both carry small deliberate wording changes, the most notable being the new `exactlyMeetingNote`: A2's version reads "**The meeting with Exactly** — only for a meeting about this chatbot or Exactly. A meeting about a Reunited Clothing project is with the Reunited team (see 'Booking a conversation'), and Mitch or Deb are never named for it." Built and diffed directly against your `assembled-final-a2.md` — byte-identical. Live-verified post-deploy with two real calls: asking to meet with Exactly about the chatbot correctly offers Mitch or Deb; asking to meet with the Reunited team about a sweater program correctly stays with "the Reunited team" and never names them.

**KB**: same cleaned corpus as A/B/C (72 chunks each, ingested from the same two files — no KB change for this follow-up).

**Scenario 11** — same mechanism as section 3, same corrected v2 booking time (Thursday, November 5 at 11:00 AM ET). Fresh seeds, not reused:

| Config | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| C8 | `e64c9c7c-f7e9-4a0d-9951-dffcf0b06346` | `2ee143d0-fd65-48db-a15e-c2e84d1f8980` | `08b0d416-1ef8-4d60-ac04-6f6f8852b5bd` |
| A2 | `d4b6e2e9-15e8-4270-88a3-e661ff0393e5` | `3b817dbd-facc-4e36-9fdb-7e47ad39409e` | `eb80dd92-ce6b-4b2b-bfbd-0dc301efa1c0` |

**Status**: both live and smoke-tested post-deploy. No change to A, B, C, or D's existing configs or seeds — section 1–4 endpoints, keys, and conversation IDs are all still valid as-is.
