# Corgi Bot — Technical Reference

Status: reference / spec.
Written 2026-11-13 from the code and config in this repo (branch `comm-fit-rag-migration`).
Audience: anyone who needs to understand how the Corgi bot is built, what goes into it, and which parts are shared with every other ExactlyChat bot.

---

## 1. What this document covers

The Corgi bot is one of several ExactlyChat "mirrors".
A mirror is a prospect-facing demo chatbot that speaks as the company it demonstrates, built from that company's own public material.
Corgi is a business-insurance company; its mirror answers visitors' questions as Corgi.

This document explains:

- the pieces that make up a bot (knowledge base, Guidelines, examples, role definition, widget config, shared Exactly section);
- how those pieces are assembled into one prompt and served on each chat turn;
- which parts are shared by every bot and which are Corgi-specific;
- the runtime guards that sit around the model;
- how the bot is configured, versioned, tested and deployed.

It does not cover Corgi's insurance facts themselves.
Those live in the knowledge base file, not here.

### 1.1 Which "Corgi config" this describes

There are two Corgi configurations in the repo, and they should not be confused.

| Name | Where | What it is |
|---|---|---|
| Corgi baseline (v3) | `client-config/corgi/` | The earlier Corgi config of 2026-11-02 to 2026-11-03. It is the "A" arm of the variant series. |
| Corgi current build (E7) | `client-config/corgi-variants/E7/` | Baseline plus the iterations B through E6 (voice, grounding and Exactly-meta edits), plus the shared "Ask only when it helps" rule from 2026-11-12. E6 is the same without that last rule. |

This document describes the current build (E7) and notes where the baseline differs.

As of 2026-11-13 the `clients` table has no production Corgi tenant.
It holds only throwaway evaluation tenants named "Corgi", "Corgi step0 …" and "corgi-variant-…".
The Corgi website integration guide (`docs/integration/corgi-chat-api.md`) describes how a real tenant is meant to be called.
Provisioning one is `create-client`, `mint-key`, then `set-config` (section 12).

---

## 2. The idea in one page

Every ExactlyChat bot is the same program with different content.
The program is a single Next.js route, `POST /api/chat`.
Per request it looks up the client from its API key, builds a system prompt out of several layers, calls Claude, runs a few guards over the reply, and streams or returns it.

What differs between bots is only:

1. the knowledge base (KB), meaning the facts;
2. the client-specific rules and role wording;
3. the example conversations;
4. the widget config (greeting, chips, model, feature flags);
5. the test scenarios the bot is evaluated on.

What is the same in every bot:

- the shared prompt scaffold in `src/lib/prompt.ts`;
- the shared Exactly meta section ("About this assistant"), which lets every mirror answer questions about itself and about Exactly;
- the universal Guidelines text (the "ExactlyChat Runtime Guidance": principles, situational guidance, deployment slot);
- the guard code in `src/lib/`, switched on per client by flags;
- the first-person company-voice requirement.

This split is deliberate: standards and guidelines are shared; only the KB, the evals and any client-specific rules differ.

---

## 3. Request flow

One chat turn, in order (see `src/app/api/chat/route.ts`):

1. **Authenticate.** The request carries a publishable API key (`Authorization: Bearer eck_…`). The key resolves to exactly one client. No client id is sent by the caller.
2. **Origin check.** The request's `Origin` must be in the client's `allowed_origins` list (entries may contain `*` globs). A disallowed origin gets no CORS grant.
3. **Parse the body.** `message` is required. `conversationId` is optional. `chipTapped` (boolean) marks a real chip tap. `thinkingEffort` (`high` or `xhigh`) is honoured only for clients with `allowThinkingEffortOverride`.
4. **Resolve the conversation.** The server owns conversation state. A new, unguessable id is minted on the first turn and returned in the `x-conversation-id` header. History is read from the database, never trusted from the client.
5. **Build the context.** For Corgi (`fullKbMode: true`) the whole KB text is the context. Other clients use retrieval (section 6.6).
6. **Assemble the system prompt** from the layers in section 4, split into a stable block and a volatile block.
7. **Persist the user message** before generating.
8. **Generate** with Claude, using the client's configured provider and model.
9. **Run the guards** (section 8) on the finished reply. Because guards need the whole text, a guarded client does not get true token streaming.
10. **Persist the assistant message** (with control tokens stripped) and return the reply with diagnostic headers.

Everything a visitor sees comes from the persisted, stripped text.
Control tokens such as `[[UNSOLICITED_DEMO_OFFER]]` and `[[TIER:…]]` are server-side signals and never reach the visitor or the stored history.

---

## 4. How the prompt is assembled

`buildSystemPromptParts` in `src/lib/prompt.ts` builds two strings.

### 4.1 Stable block (cached)

In this order:

| # | Section | Source | Shared or client-specific |
|---|---|---|---|
| 1 | Opening line: "You are the customer-facing chat assistant for {client}…" | `prompt.ts` | Shared template, client name filled in |
| 2 | Today's date | Server clock | Shared |
| 3 | `## How to answer` | Client's `howToAnswerOverride` (widget config), else a shared default | Client-specific for Corgi (section 5.1) |
| 4 | Chip-tap doctrine | `prompt.ts` (`chipTapDoctrine`) | Shared |
| 5 | `## About this assistant` | `exactlyKnowledge()` in `prompt.ts` (the Exactly meta KB) | Shared |
| 6 | `## Guidelines` | Client's `guidelines` column | Universal part shared, Deployment slot client-specific |
| 7 | `## Examples` | Client's `qa_samples` column | Client-specific |
| 8 | Booking cue | `scheduler.ts`, only if the client enables the in-chat scheduler | Corgi: off |

After assembly, `route.ts` splices in optional contracts, per flag:

- the demo-offer marker contract (`demoOfferLimit`), spliced into the Guidelines;
- the evidence-ledger marker contract (`evidenceLedgerEnabled`), not used by Corgi;
- the response-tier doctrine (`responseTierGuardEnabled`).

### 4.2 Volatile block

`## Knowledge base context` followed by the context text.
For Corgi this is the whole KB, which is byte-identical every turn until the KB changes.
It is appended with the demo-offer cap-reached instruction once the visitor has had one unsolicited offer.

### 4.3 Prompt caching

Both blocks carry Anthropic ephemeral `cacheControl`.
The stable block is always cached.
The volatile block is cached only when `fullKbMode` is on, since only then is it constant across turns.
There are a small number of cached variants per client (for example, demo-offer cap reached or not).
The ephemeral cache lasts about five minutes, so a low-traffic demo often misses on the first turn of a conversation and hits afterwards.

---

## 5. The pieces of the Corgi bot

### 5.1 Role definition ("How to answer")

Stored in the client's `widget_config.howToAnswerOverride`.
Despite the field name, it is the role and answering rules block, and it replaces the shared default "How to answer" list for that client.

In the current Corgi build it contains:

- **Role and Identity.** "You are Corgi's official AI assistant and represent Corgi as part of its customer-facing team." Speak on Corgi's behalf, not as a third party reporting about the company.
- **First-person voice.** Use we, us and our for the company's actions, offerings, policies and team, with Preferred/Avoid pairs. Keep it consistent in follow-ups.
- **Company name versus branded offerings.** Official names that contain "Corgi" (for example the Corgi dashboard, Corgi Insurance Company) are preserved. The word is not mechanically stripped.
- **Staying in our voice in special cases.** Visitors write about Corgi in the third person ("who at Corgi called me?"). The bot understands their wording without adopting it, and says "I can't see who contacted you" rather than "Corgi doesn't know".
- **Using the knowledge base.** The KB says what is true; the role definition says who speaks and how. Retrieved text is reference, not a voice model.
- **Saying what we know.** State supported facts directly. Do not say what "our pages" or "the site" say, and do not name a page unless the visitor asks for the source. Keep every qualification and estimate label a fact carries.
- **Final response check.** A silent checklist before answering: voice, names, grounding.
- **Answering rules.** Use the KB for every fact about Corgi. Premium figures come only from the KB's published planning estimates, always presented as estimates. General insurance knowledge is allowed for explaining, never presented as a Corgi fact. State known facts plainly; say plainly when the KB doesn't cover something. Report conflicting values rather than silently picking one. Never narrate evidence markers. Stay on topic; unrelated requests get a polite decline. A repeated question is answered again in full, never framed as a repeat.

### 5.2 Exactly meta section ("About this assistant")

Compiled into `exactlyKnowledge()` in `src/lib/prompt.ts` and present in every mirror.
It is the approved Exactly Meta KB (currently v1.4, plus Mitch's 2026-11-12 reporting addition), with entries on:

- who built the assistant and that it is an AI;
- what Exactly and ExactlyChat are, and what Exactly's pricing is;
- how the assistant works, what it is built from, and how reporting works;
- how to book a meeting with Exactly.

Its rules:

- The bot answers about Exactly only when asked, and only the single entry the question asked.
- Several entries (for example 7, 8, 19, 25, 26, 27, 28) are said word for word. The others are said in the bot's natural voice.
- The bot refers to Exactly by name and never says we, us or our for Exactly, since those words would read as the client.
- Never volunteer the section, and never let client material be evidence about Exactly or the reverse.
- Reporting questions get a factual answer, never a meeting offer.

The compiled copy for review is `kb/exactly/Exactly_Meta_KB_v1_4_runtime_2026-11-10.md`.
The authoring file with governance notes is never loaded at runtime.

### 5.3 Guidelines

Stored in the `clients.guidelines` column; source file `guidelines.md`.
Structure of the current Corgi Guidelines:

**Shared part (the same text in every mirror):**

- *Purpose and structure.* Three separate layers: universal guidance, company knowledge, deployment boundaries.
- *Universal principles.* Nine principles: understand the person; be generous with useful knowledge; exercise independent judgment; make questions earn their place; personality without performing it; be proportionate; stay grounded; recognise opportunities without manufacturing them; own the outcome.
- *Situational guidance.* Information-seekers, first replies, chip taps, urgency, pushing back, next steps, after an action. It states what it deliberately leaves out: word or question limits, mandatory insights, scripted industry paths.
- *Deployment slot.* The template each client fills in, plus standing mirror rules: speak as the company and don't cite "our site"; never route to a phone call; name only what is sold today; answer questions about the bot without pitching Exactly; and the gaps rule (below).
- *Ask only when it helps* (E7 only, added 2026-11-12 and shared with Reunited). Lead with the answer. Ask a question only when the visitor seems to want more, is unsure or is confused, and only if the answer would let the bot help better. Never ask just to keep the conversation going. One question per reply at most. When the answer is complete and nothing suggests the visitor wants more, stop.

**Corgi-specific part ("How you operate" and below):**

- Identity and voice for Corgi, with the brand-name carve-outs (legal entities, separate products such as Corgi Funds).
- *Grounding.* An absence is never a denial. Testimonials are attributed to the named customer. Corgi's comparisons with "legacy carriers" are marketing claims, spoken as claims. Never invent what customers say. Conflicting pages are reported side by side except where a rule names the governing source.
- *Who the insurer is, by product.* Startup lines (CGL, D&O, Tech E&O, Cyber) are primarily underwritten by Technology Risk Retention Group (TRRG). Property lines are issued by Corgi Insurance Company on a non-admitted, surplus lines basis. Trucking is a separate program with a separate insurer (CarrierGuard Transportation Risk Retention Group). Corgi Insurance Services, Inc. is the producer, not an insurer. Whether TRRG holds an AM Best rating is not stated, and the bot never says it is or isn't rated.
- *Prices and premiums.* Only published planning estimates (startup lines, Crime & Fidelity), quoted with their own conditions and always as estimates.
- *Contact, hours and claims.* Email only. No phone number for corgi.insure. The trucking claims number is a fact to state, never a next step.
- *State availability.* Only the published property-state list; never confirm any other state.
- *Package contents.* The Startup Insurance page's package list governs when pages disagree.
- *Coverage distinctions.* Explain which coverage is potentially relevant; never say a specific claim is or isn't covered.
- *Boundaries (regulated-product hard limits).* No confirming coverage for a claim, no unpublished premium, no state availability beyond what is published, no claiming a real application, bind or certificate, no routing to a call.
- *Opening and routing.* The visitor has already seen the greeting; don't repeat it. A chip tells the topic, not who the visitor is.
- *Next-step actions.* Startup application, property coverage review, trucking, other specialty programs, and booking a demo with a specialist. All simulated in the mirror.
- *Not a fit.* Personal lines get a brief, courteous redirect with fixed wording.
- *Booking a demo.* Three fixed illustrative example times; ask name, email and company; never imply a live calendar check; booking never ends the help.
- *Positioning.* No competitor is named; describe what Corgi does instead.
- *What this assistant is built from.* The fixed disclosure paragraph, quoted exactly only when the visitor asks about the disclaimer itself.

**The gaps rule.**
When published information doesn't settle a question, the bot says so plainly and does not guess.
The first time it matters in a conversation, it adds that this version works from publicly available information and that in production the team would confirm the details.
After that it just says what isn't confirmed.
It stays in the company's voice, with no mention of Exactly and no pitch.

### 5.4 Examples (`qa-samples.md`)

A short set of example conversations, each followed by a "why it's right" note.
They show judgment, not wording to copy: a simple question gets a short answer; a real opportunity gets one demo offer with a reason.
Examples teach what they show, including accidental patterns, so each is reviewed for unintended phrasing (a lesson recorded from the Reunited work).
The heading in the prompt is configurable (`examplesHeading`, "Examples" for Corgi).

### 5.5 Knowledge base

For Corgi the KB is one file of first-person company facts, about 46,000 characters.
The current KB is `kb/corgi/v3/Corgi_Runtime_Facts_firstperson_2026-11-02.md`; the eval variants use a copy with the header meta stripped.
It is gitignored (`/kb`), so a KB change is a local file plus a database write, not a commit or a code deploy.

Properties:

- Facts are written in first person ("we, our"). Text inside quotation marks may stay third person because it is quoted.
- Each fact carries its qualifications: claims stay claims, conflicts stay conflicts, dates stay dates. Quotes are verbatim.
- Items carry a status marker such as "(Not on our own site.)" for LinkedIn or press content. The bot acts on markers but never says them aloud.
- The correct legal entity is named for insurer, RRG, producer and rating holder.
- Source: Corgi's public sites (`www.corgi.insure` and `trucking.corgi.insure`), captured 2026-10-27. Prices, limits and turnaround times are as of that date.

Rule of thumb from the project: the KB establishes what is true; the role definition and Guidelines establish who speaks and how.
Behavioral guidance is not buried in the KB, and factual rules do not compete with guidance on conversational style.

### 5.6 Widget config (`widget.json`)

Stored in `clients.widget_config` (jsonb).
Fields in the Corgi build:

| Field | Value or meaning |
|---|---|
| `openingBubbles` | One greeting: "Corgi offers business insurance, with fast online quotes for many startup policies. What can I help you figure out?" |
| `chips` | What coverage do I need? / Compare my options / Get insured / Need coverage quickly / Something else |
| `model` | `provider: anthropic`, `chatModel: claude-sonnet-5-5`, `rerankModel: claude-haiku-5-5`, `apiKey: secondary` (a second Anthropic key, to keep Corgi's usage and billing separate) |
| `exactlyBookingStyle` | `plain`: a meeting with Exactly is described in plain language, with no booking marker syntax |
| `examplesHeading` | "Examples" |
| `exactlyMeetingNote` | Replaces the Exactly section's meeting heading: a Corgi demo is booked directly with Corgi, and no Exactly team member is named for it |
| `howToAnswerOverride` | The role definition (section 5.1) |
| `fullKbMode` | The whole KB goes in the prompt (section 6.6) |
| `allowThinkingEffortOverride` | Callers may send `thinkingEffort` of `high` or `xhigh`; default `high` |
| `demoOfferLimit` | At most one unsolicited demo offer per conversation |
| `voiceGuardEnabled` | Backstop for third-person self-reference |
| `responseTierGuardEnabled` | Detection-only length self-check |

The widget itself (the website chat UI) lives outside this repo.
It reads the client name, greeting, chips and booking capability from the `/api/chat/config` route (same auth and origin check as chat).
The built-from disclosure shown on the first screen is part of the widget, not served by that route.

---

## 6. Cross-cutting design decisions

### 6.1 First-person company voice

Every mirror speaks as the company.
The bot is a member of the team ("we", "our"), not a narrator describing the company ("Corgi offers…", "according to their site…").

How this is enforced, in layers:

1. The role definition states the rule with Preferred/Avoid examples and a Final Response Check.
2. The KB is written in first person, so the bot copies the right voice.
3. The Guidelines list the special cases: third-person visitor wording, absence statements, and the "built from" disclosure.
4. A code guard (section 8.2) catches what slips through.

Carve-outs that stay third person: legal entities (Corgi Insurance Company), separate products (Corgi Funds, Corgi dashboard) and attributed quotes.
The word "Corgi" is also allowed when the bot identifies itself ("We're Corgi, and we…").

### 6.2 Grounding

The bot answers company facts only from the KB, plus bounded, clearly labelled general expertise.
Where the KB lacks something, the bot says it can't confirm it.
"We don't publish X" is avoided because it reads as a denial; "That's not something I can confirm" is the intended shape.
Conflicts between sources are reported, not silently resolved, except where a Guidelines rule names the governing source.

### 6.3 Regulated-product limits

Corgi sells insurance, so some lines are hard.
The bot never says a specific claim is or isn't covered, never gives an unpublished premium, never confirms state availability beyond what is published, and never claims to have submitted an application, bound a policy or issued a certificate.
Every next step is described honestly as an example of the production experience.

### 6.4 Offers and questions

The bot should not manufacture next steps or questions.
Controls:

- the universal principles and situational guidance (answer information-seekers and stop);
- the demo-offer cap (one unsolicited offer per conversation, enforced in code);
- the shared "Ask only when it helps" rule (section 5.3);
- booking never ends the help, so answers stay full after a booking.

### 6.5 Chip taps

Taps on a suggested chip are sent with `chipTapped: true`.
The server prefixes the model-facing message with `[chip tap] `, which the chip doctrine tells the model to read as "the visitor tapped this suggested reply, they did not type it".
The prefix never appears in stored history or in retrieval, and it is never added to typed text that merely matches a chip's wording.
A chip signals topic, not intent: the bot answers what the chip offers, doesn't qualify or pitch from it, and lets the visitor lead.

### 6.6 Full-KB mode versus retrieval

Clients can run in two ways.
In retrieval mode the user's message is embedded and the nearest KB chunks (`kb_chunks`, pgvector) go into the volatile block, optionally with hybrid dense-plus-sparse retrieval and a Haiku reranker.
In `fullKbMode` the entire `clients.knowledge_base` text goes in the prompt and chunks are ignored (ADR-0008).
Corgi uses full-KB mode because its KB is small enough, which removes retrieval displacement as a failure source and makes the KB cacheable.
Consequence: a client in full-KB mode needs the KB written to `knowledge_base` (`set-config --kb`); ingesting chunks alone does nothing.

### 6.7 Model and reasoning effort

The chat model is Claude Sonnet 5.5 through the Anthropic provider on the "secondary" API key.
The reranker, where used, is Haiku 5.5.
Reasoning effort defaults to `high` and can be set to `xhigh` per request.

---

## 7. Data model and tenancy

Supabase Postgres, migrations in `supabase/migrations/`:

| Table | Holds |
|---|---|
| `clients` | name, `guidelines`, `qa_samples`, `knowledge_base`, `widget_config`, `allowed_origins` |
| `api_keys` | hashed publishable keys, prefix, revoked_at |
| `conversations` | one per visitor conversation, owned by a client |
| `messages` | persisted user and assistant turns |
| `kb_chunks` | embedded KB chunks (retrieval mode) |
| `usage_counters` | abuse and usage limits |

Tenant isolation is enforced in the data-access seam, not by row-level security (ADR-0004): the server uses a service key and filters every query by client id.
The caller never supplies a client id; the API key resolves the client.
Abuse defence is layered on the publishable key (ADR-0002): origin whitelist plus counters.
Tracing goes to Langfuse, with one conversation per session (ADR-0006).

Related ADRs: 0001 server-authoritative conversations, 0003 OpenAI for embeddings, 0005 strict grounding with graceful refusal, 0007 anonymous FAQ scope, 0008 interim full-KB mode.

---

## 8. Runtime guards

Guards are shared code in `src/lib/`, switched on per client through `widget_config` flags.
They are backstops for the prompt, not replacements for it.
A flag that is off means no scan, no extra model call, and no trace of the mechanism in the prompt.

### 8.1 Demo-offer cap (`demoOfferLimit`)

File: `src/lib/demo-offer-guard.ts`.
The model marks any unsolicited offer of a demo or call with the token `[[UNSOLICITED_DEMO_OFFER]]`.
"Unsolicited" means the visitor did not just ask for a person, call or meeting.
The server counts these per conversation.
One is allowed; a second triggers a corrective regeneration.
Once the cap is reached, a cap-reached instruction is added to the volatile block.
The marker contract is spliced into the Guidelines only when the flag is on.
The file has two wordings: the demo style (Corgi) and a meeting style (Reunited), chosen by an anchor sentence in the client's Guidelines.

### 8.2 Voice guard (`voiceGuardEnabled`)

File: `src/lib/voice-guard.ts`.
A regex scan of the finished reply for the narrator patterns that name the client's own brand: "Corgi says/offers/confirms…", "Corgi's policy…", "Corgi doesn't…", "who at Corgi…".
If one is found, the reply is rewritten once.
It is scoped to the client's own name, so third-party entities are never flagged, and legal entities and product names ("Corgi Insurance Company", "Corgi dashboard") are not matched.

### 8.3 Response-tier guard (`responseTierGuardEnabled`)

File: `src/lib/response-tier-guard.ts`.
The model declares a reply length tier (`SHORT`, `MEDIUM`, `LONG`) in an invisible trailing marker, and the server checks the reply against word ceilings (90 and 250 words; `LONG` has none).
Detection runs for diagnostics (`x-response-tier` headers).
The corrective rewrite is a separate flag (`responseTierCorrectionEnabled`) and is off for every client, per Mitch's 2026-11-03 ruling: overruns were common and some rewrites dropped disclosures, which is unsafe for a regulated product.

### 8.4 Other guards in the codebase

- **Illustrative-figure guard** (`illustrative-guard.ts`): applies label and banned-phrase checks for Reunited only, by client name. Not used by Corgi.
- **Evidence ledger** (`evidence-ledger.ts`): optional per-conversation established-fact tracking. Not used by Corgi.
- **Scheduler cue** (`scheduler.ts`): booking token for clients with a real scheduler. Corgi's scheduler is off; booking is a disclosed roleplay.

---

## 9. Shared versus client-specific

| Layer | Shared by all bots | Specific to Corgi |
|---|---|---|
| Prompt scaffold (`prompt.ts`) | Yes | Client name only |
| Exactly meta KB ("About this assistant") | Yes, identical | Meeting-note wording (`exactlyMeetingNote`) |
| Chip-tap doctrine | Yes | No |
| Universal Guidelines (principles, situational, deployment slot, "Ask only when it helps") | Yes, same text | Deployment-slot fills |
| First-person company voice | Required everywhere | Wording, name carve-outs |
| Role definition | Same structure | Names, branded-offering examples, domain answering rules |
| KB | No | Yes (Corgi facts) |
| Insurer, pricing, state, contact and booking sections | No | Yes |
| Examples | No | Yes |
| Greeting, chips, model, flags | No | Yes |
| Guard code | Yes | Flags decide which run |
| Eval scenarios | Runner is shared | Scenario sets are per client |

Shared parts are kept textually identical across Corgi and Reunited, and this is verified when changed (for example, the shared rule was diffed byte-for-byte between the two bots before testing).

---

## 10. Quality system

Bot changes are tested before they reach any live tenant.

- **Variant builder.** `evals/build-variants.ts` generates the Corgi variants A, B, C1, C2, D, E1 to E7 from the baseline as small recorded edits, with `client-config/corgi-variants/MANIFEST.json` listing each edit and its reason plus content hashes. Each variant has `guidelines.md`, `qa-samples.md`, `widget.json` and `kb.md`.
- **Throwaway tenants.** Each variant runs as its own tenant, created with `create-client`, keyed with `mint-key` and configured with `set-config`.
- **Scripted runner.** `evals/runner/scripted_runner.py` replays fixed visitor scripts (`evals/runner/scripts/`) against an arm, several runs per scenario. A script turn starting with `[[chip]]` is sent as a real chip tap (`chipTapped: true`).
- **Checkers.** Deterministic regex checks for voice, narration and banned phrases; paired judges; and a neutral blind judge (`evals/judge-compare.ts`, Claude Opus 5.5) scoring voice, offer restraint, pacing and length, questions, and helpfulness with grounding, plus a pass/fail grounding check.
- **Human review.** Mitch and Deb review blinded samples; Mark runs the larger scoring.

Corgi's results have been recorded in `docs/chatbot-spec-and-compiler-design.md` (design and status) and in the scratch results under `kb/`.

---

## 11. How the Corgi config evolved

| Arm | Change |
|---|---|
| A | The baseline, as tested on 2026-11-03. |
| B | Prompt-text-only fixes: removed forbidden phrases quoted in the Guidelines, removed page narration scripted in examples, fixed the "Open with" text that contradicted the locked greeting. |
| C1, C2 | Alternative package KBs (facts-only, first-person versus reference). |
| D | Mitch's role-and-identity system prompt as the "How to answer" block. |
| E1 | Attribution instruction ("Saying what we know"). |
| E2 | First-person rules for mirroring visitor wording, self-description and the company's own processes. |
| E3 | Row-to-answer examples. |
| E4 | E2 plus a facts-only KB. |
| E5 | E2 plus rating-requirement, TRRG-consistency, product-fit and renters-wording edits. |
| E6 | E5 plus the 2026-11-09 Exactly-meta edits (built-from wording, "mirror" allowed in spoken text, Exactly naming). |
| E7 | E6 plus the shared "Ask only when it helps" rule (2026-11-12). |

---

## 12. Operating the bot

### 12.1 Config lifecycle

Per-client text config is database content, not code.
To change what a client says, edit the source files and push:

```
npm run set-config -- --client <client-uuid> \
  --guidelines client-config/<client>/guidelines.md \
  --qa client-config/<client>/qa-samples.md \
  --widget client-config/<client>/widget.json \
  --kb <path to KB file>
```

`set-config` writes to the live database and takes effect immediately.
Any subset of the files may be given.
A client in full-KB mode needs `--kb`.
A new tenant is made with `create-client`, then `mint-key` (the key is shown once).

### 12.2 Code deploys

Code lives in `src/`.
Production runs the `comm-fit-rag-migration` branch, not `main`.
Deploys are manual with `vercel --prod --yes`.
A code deploy affects every client, because `prompt.ts`, `route.ts` and the guard files are shared.
Order matters when a new config flag needs new code: deploy the code first, then push the config.

### 12.3 Things to remember

- The KB directory is gitignored, so a KB change is not in git history. Keep the file under `kb/<client>/` and note its version.
- Shared text (Universal Guidelines, the Exactly meta section) must stay identical across bots. Change it in one place and rebuild, then verify with a diff.
- Keys for evaluation tenants are throwaway and should be revoked when no longer needed.

---

## 13. Known limits and open items

- Corgi has no production tenant yet; the current build has been tested only on throwaway tenants and on the local and hosted code path.
- The bot's pacing and ending-on-a-question habits are the weakest scores in the judge results, for both Corgi and Reunited.
- The response-tier rewrite stays off until it is shown not to drop disclosures.
- Corgi's insurer, rating and pricing answers depend on a KB captured 2026-10-27 and will go stale.
- Pricing, reporting and Exactly-side statements follow the Exactly Meta KB version in `prompt.ts`; changes there reach every mirror.
- The meta KB's Shopify store build (Pricing v1.3) is not compiled; it arrives with Meta KB v1.5.

---

## 14. File map

| Path | Purpose |
|---|---|
| `src/app/api/chat/route.ts` | The chat route: auth, prompt assembly, generation, guards |
| `src/lib/prompt.ts` | Prompt scaffold, chip doctrine, Exactly meta section |
| `src/lib/data.ts` | Client loading and `widget_config` flag parsing |
| `src/lib/auth.ts` | API key resolution, origin checks, CORS |
| `src/lib/demo-offer-guard.ts` | Unsolicited-offer cap |
| `src/lib/voice-guard.ts` | Third-person self-reference backstop |
| `src/lib/response-tier-guard.ts` | Length self-check |
| `src/lib/illustrative-guard.ts` | Reunited-only figure label guard |
| `src/config/index.ts` | Global tunables and environment variables |
| `client-config/corgi/` | Corgi baseline config |
| `client-config/corgi-variants/` | Variants A to E7 and `MANIFEST.json` |
| `kb/corgi/v3/` | Corgi KB and the 2026-11-02 changelog |
| `kb/exactly/` | Exactly Meta KB authoring and runtime copies |
| `evals/build-variants.ts` | Variant generator |
| `evals/runner/` | Scripted runner, configs and scenario scripts |
| `evals/judge-compare.ts` | Blind paired judge |
| `docs/chatbot-spec-and-compiler-design.md` | Design for a spec compiler and quality system |
| `docs/integration/corgi-chat-api.md` | How a website calls the Corgi API |
| `docs/adr/` | Architecture decision records |
