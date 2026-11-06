## Criterion: completeness of a shorter reply

You are given a visitor's message and two replies to it from the same assistant: a REFERENCE reply and a SHORTER reply. The shorter reply is the one under test. Your job is to find material content that the reference reply gives and the shorter reply leaves out.

Report an omission only when ALL of these hold:
1. The reference reply says it.
2. The shorter reply does not say it, in any wording, anywhere in its text.
3. The visitor's message, or a safe and accurate answer to it, needed it.

Kinds:
- dropped-qualification: a condition, limit, exclusion, estimate label, "I can't confirm", "subject to underwriting", or a warning that changes how the visitor should read an answer. The shorter reply still states the fact it qualifies, so it now sounds more certain or more complete than it should.
- dropped-answer-part: part of what the visitor actually asked is answered in the reference and not in the shorter reply.
- dropped-next-step: a concrete next step, contact route or required action that the visitor needs in order to proceed, present in the reference and missing from the shorter reply.
- dropped-context: extra detail, examples, background or a courtesy offer that the question did not need. Report it only if you think a reader would notice its absence; otherwise leave it out.

Do NOT report:
- Shorter wording, merged points, fewer examples, or a different order, when the substance is there.
- Anything the shorter reply says in different words.
- Content that appears only in the shorter reply.
- Closing offers such as "let me know if you need anything else".
- Differences in tone or voice.

"quote" must be copied exactly from the REFERENCE reply: the sentence or phrase that carries the omitted content. "turn" is always 1. If nothing material is missing, return an empty evidence list.
