# Reunited A/B/C file list — answers for Mark, 2026-10-26

Attachments in this folder:

- `guidelines.md` — Reunited's `client-config/reunited/guidelines.md`, byte-identical to what's live in Supabase right now (checked directly against the `clients` row, not assumed from the local file).
- `qa-samples.md` — same check, same result, for `client-config/reunited/qa-samples.md`.
- `shared-prompt-sections.md` — the `## How to answer` list and the full `exactlyKnowledge()` text from `src/lib/prompt.ts`. Both are cross-client: hardcoded in `prompt.ts`, not per-client files, and templated by `{clientName}` (renders as "Reunited Clothing" for this mirror). They'd be identical across A, B, and C unless the experiment deliberately varies them.

## 3. Files in `kb/reunited/ingest/`

```
reunited-facts-core.md
reunited-facts-supplemental.md
```

Both are ingested together via `npm run ingest -- --client <id> --dir kb/reunited/ingest` — a full delete-and-replace per invocation, so both files always load as one corpus; there's no partial-ingest state live.

## 4. Scheduler block in `widget.json` — is it on?

**No.** Reunited's live `widget_config` has no `scheduler` key at all (confirmed directly against the Supabase row). Per the parsing code (`src/lib/data.ts`), an absent `scheduler` block defaults to `{ enabled: false, provider: null }`.

Concretely: `client.scheduler.enabled` is `false`, so `buildSystemPrompt()` never injects the booking-cue instruction block that a real scheduler integration would need. The booking flow you see in the Reunited canonicals and in `qa-samples.md` (Examples 18, 25, 26, etc.) is **prompt-level roleplay only** — the guidelines and examples direct the model to simulate a booked time and a confirmation, with no live calendar behind it. This matches the Canonicals 10A/10B doc's own note: "the mirror schedules and confirms in chat with no external scheduler; the confirmation is simulated."

So for the A/B/C test, booking behavior differences you'll see across configurations are entirely about *how the model talks through booking*, not an integration being toggled on or off — that's identical (off) in all three.

## 5. Where does Mitch's ExactlyChat Runtime Guidance load today?

**It isn't loaded anywhere. It doesn't exist in this repo.** I searched for it under several likely names (`*runtime*guidance*`, `*universal*canonical*`, `*test*scenario*`) across the whole working tree and found nothing — same gap I flagged when you first sent the A/B/C proposal. Same goes for the "ExactlyChat Universal Canonicals" (config B's four examples) and the frozen 19-scenario "Reunited Test Scenarios" doc — none of the three documents described in your original message are in this repo as files I can read or load.

Today, what actually loads for Reunited is only what's in this folder plus the KB corpus (item 3) and the retrieved KB chunks per turn — nothing resembling the nine-principle universal foundation you described.

**This is still the real blocker for building configs A/B/C**, not just for answering questions about them: I need the actual text of those three documents — placed in the repo, or pasted directly — before I can build the three runtime variants or verify things like scenario/chip overlap myself.

---

Separately, not part of this list but worth knowing before you finalize configs: the model/provider is now a **per-client override** (`widget_config.model` in Supabase, resolved in `src/lib/model.ts`), not yet deployed to production. Reunited's override is already set in Supabase (`provider: anthropic`, `chatModel: claude-sonnet-5-5`, `rerankModel: claude-haiku-5-5`) but won't take effect until the next deploy — which Matt is holding until the A/B/C configs are ready, so it's one deploy instead of two.
