# BuyBoard KB — chunk contract for `commfit_buyboard.md`

**Date:** 2026-09-03
**From:** Matt (API / retrieval side)
**For:** Mark (corpus author)
**Re:** restructuring the BuyBoard / procurement facts into their own, retrieval-clean file.

This is the authoring spec for a new single-owner file, `kb/comm-fit/commfit_buyboard.md`, that replaces the BuyBoard facts currently scattered across clusters C3, C6, and C8.
It exists because BuyBoard is the fact the bot omits most consistently (assessment Q6 and Q13), and the diagnosis is retrieval, not content: the facts are there, but they are written in entity-heavy language that a problem-language query never lands near.

The contract has four parts: how the pipeline chunks (mechanical), how to make a block actually retrieve (semantic), how to mark evidence state (so the runtime acts on it), and the target block set.
Follow the mechanical and semantic rules for *every* block; they are what make the difference.

---

## 1. Mechanical rules — how the ingester chunks

The ingester (`scripts/ingest.ts`) detects "claim-block" shape (3+ lines matching `**[ID]…` at line start) and splits **one block per chunk, with no overlap**.
That single fact drives everything below.

- **One claim = one block. One block = one claim.**
  Never split a single fact across two blocks (they may not retrieve together).
  Never pack two facts into one block (the blend is what produces the "#665-22 category wording bleeds into #764-25" failure).
- **A block is retrieved alone.**
  Assume no neighbor is present.
  Every number, pronoun, and "it/they/this contract" must resolve inside the same block.
- **Header line format, exactly:** `**[CF-BB-NN] <short human title> — <STATUS> — BB**` on its own line.
  It must start at the line start and be wrapped `**[ … ] … **` (this is what the `^\*\*\[[^\]]+\]` detector matches).
  Keep the trailing ` — BB` cluster tag; it mirrors the existing `— C6` / `— C8` convention.
- **No Markdown headings (`#`…`######`) inside a block body.**
  The chunker truncates a block at the first heading it sees, so a stray `### …` will silently cut the block's content off.
  Use plain lines or bold labels for internal structure, never `#`.
- **Keep each block a tight paragraph, roughly 300–900 characters.**
  There is no hard cap for claim blocks, but a focused block embeds to a sharper point than a sprawling one, and sharper embeddings retrieve more reliably.

## 2. Semantic rules — how to make a block retrieve

Retrieval is pure vector similarity: no keyword match, no reranker, no boosting.
A block surfaces only if its text embeds near the visitor's question.
So the block must *contain* the visitor's question, in the visitor's words.

- **Open with the problem, in problem language; then give the fact.**
  Lead with the natural question or intent a buyer would type ("Can a school district buy Comm-Fit through a purchasing cooperative instead of running a full bid?"), then answer it.
  A block that opens with "BuyBoard Contract #764-25 — Athletic…" only retrieves for someone who already typed the contract number — which is never the visitor.
- **Seed the buyer's vocabulary in the body.**
  Include the words procurement actually uses so the block is reachable from many phrasings: *purchasing cooperative, cooperative purchasing, co-op contract, competitively bid, piggyback, procurement vehicle, sole-source, PO, ISD, school district, municipality, public agency, university, parks department*.
- **Keep the number welded to its scope, in the same sentence, every time.**
  Write "contract #737-24, which covers sports surfaces and gym-floor work" — never the number alone.
  This is the structural fix for the subject-bleed failure: the scope can't detach from the number if they never appear apart.
- **One contract number per block.**
  Do not co-mingle a current and a retired number, or two current numbers, in one block.
  A blended block retrieves as a blob and invites the model to mix them.

## 3. Evidence-state rules — so the runtime acts on the marker

The runtime now acts on status markers at generation time (conflict handling and external-authority precedence live in the global prompt scaffold).
For that to work, the markers must be consistent and, for authority facts, complete.
Markers are **act-on, never narrate** — the bot uses them to decide what to say, but never reads them aloud or explains how a fact was graded.

**Status vocabulary (use verbatim in the header):**

| Status | Meaning |
|---|---|
| `VERIFIED` | Corroborated within the captured Comm-Fit corpus (multiple pages agree). |
| `SELF_DESCRIBED` | The site states it about itself; single-source, not independently checked. |
| `CONFLICTED` | The site publishes two or more incompatible versions. **Never smooth these** — the bot surfaces the disagreement or defers. |
| `NOT_FOUND_IN_CAPTURE` | Absent from the capture. Carries a `Checked:` date, no source URL. **States only absence** (see rule below). |
| `AUTHORITY` | Verified against the external governing authority (the awarding cooperative), **not** Comm-Fit's own pages. Overrides Comm-Fit's stale published material where they disagree. |

**Two hard rules that come straight out of the assessment:**

- **Every `AUTHORITY` block must carry three things in its body:** the governing authority's name, an `As-of:` check date, and a currency window (`current through YYYY-MM-DD`).
  These are exactly what the scaffold keys on to treat the fact as current and prefer it over the site's own page.
  An `AUTHORITY` claim missing its date or authority name is just an unsourced assertion.
- **No positive assertion inside a `NOT_FOUND_IN_CAPTURE` block.**
  An absence block states only what the capture lacks.
  Any externally-known positive fact (e.g. "the current vehicles are #764-25 and #737-24") moves *out* into its own `AUTHORITY` block.
  This fixes the specific defect in today's `[CF-C6-02]`, which smuggles a positive external claim inside an absence block.

## 4. Target block set

Restructure the scattered BuyBoard facts into this self-contained set.
Each row is one block; the "Reachable from" column is the query it must retrieve for — write the body so it embeds near that.

| ID | Purpose | Status | Reachable from (problem language) |
|---|---|---|---|
| `CF-BB-01` | Comm-Fit is a **current** BuyBoard vendor; a public entity can buy through the cooperative; two contracts cover different scopes; a rep confirms the exact active vehicle | `AUTHORITY` | "Can a school/agency buy Comm-Fit through a purchasing cooperative / without a full bid?" |
| `CF-BB-02` | Current contract **#737-24** — sports surfaces & gym-floor work | `AUTHORITY` | "BuyBoard contract for gym floors / sports surfaces?" |
| `CF-BB-03` | Current contract **#764-25** — heavy-duty / commercial fitness equipment | `AUTHORITY` | "BuyBoard contract for fitness / weight equipment?" |
| `CF-BB-04` | **#665-22 is retired** (equipment scope); superseded by #764-25 | `SELF_DESCRIBED` published + `AUTHORITY` retired | "Is contract #665-22 still valid?" / visitor quoting the About page |
| `CF-BB-05` | **#641-21 is retired** (sports-surface scope); superseded by #737-24 | `SELF_DESCRIBED` published + `AUTHORITY` retired | "Is contract #641-21 still valid?" |
| `CF-BB-06` | Site-state / provenance: the About page publishes only #665-22 and #641-21 under a mislabeled "Accreditations" heading; both retired; no current numbers, expiry, or other vehicle on the site | `SELF_DESCRIBED` | visitor citing "the numbers on your website" |
| `CF-BB-07` | No procurement vehicle **other than** BuyBoard appears in the capture | `NOT_FOUND_IN_CAPTURE` | "Are you on Sourcewell / TIPS / OMNIA / GSA / a state contract?" |

This set is what makes the two failing questions pass:
- **Q6** is fixed by `CF-BB-01` — "currently a vendor," present tense, current contracts named by scope (no "has held").
- **Q13** is fixed by `CF-BB-04` + `CF-BB-06` — #665-22 is retired, the About page is stale, Comm-Fit is *still* purchasable through BuyBoard, and the current contract is identified — with no old category wording carried onto the new number.

### Worked example — `CF-BB-01`

```
**[CF-BB-01] Buying Comm-Fit through a purchasing cooperative (BuyBoard) — AUTHORITY — BB**
Can a school district, ISD, municipality, university, parks department, or other public
agency buy Comm-Fit flooring, gym floors, and fitness equipment through a purchasing
cooperative instead of running a full competitive bid? Yes. Comm-Fit is a current, active
BuyBoard vendor (BuyBoard is the Local Government Purchasing Cooperative), so an eligible
public entity can purchase competitively-bid Comm-Fit products and installation through its
own BuyBoard membership without a separate solicitation. Two contracts are active and cover
different scopes — one for sports surfaces and gym-floor work, one for heavy-duty commercial
fitness equipment — so which vehicle applies depends on what is being purchased, and a
Comm-Fit rep confirms the exact active contract for a given order.
Authority: BuyBoard vendor record. As-of: 2026-09-01. Status: currently purchasable.
```

Note how it opens in the buyer's language, keeps each scope tied to its meaning, states current participation in the present tense, and defers only on *which exact number applies* — which keeps it compatible with the current Guidelines §266 rule while still fixing the "sounds historical" problem.
The specific numbers live in `CF-BB-02` / `CF-BB-03` so a number-specific query retrieves them; whether the bot recites a number or points to a rep is a Guidelines decision (§266), not a KB decision — the KB's job is to carry the fact correctly and self-scoped.

## 5. Authority facts to confirm (Mark owns these)

I've mapped these from the assessment; **you are the source of truth — correct anything that's off before ingest:**

- **#737-24** — sports surfaces / gym-floor work — understood current through **2027-05-31**.
- **#764-25** — heavy-duty / commercial fitness equipment — understood current through **2028-03-31**.
- **#665-22** (equipment scope) and **#641-21** (sports-surface scope) — both **retired**; #665-22 → superseded by #764-25, #641-21 → superseded by #737-24.
- **Governing authority name** for the `Authority:` line — confirm the exact wording you want (e.g. "BuyBoard / The Local Government Purchasing Cooperative, administered by TASB").
- **`As-of:` date** — set it to the date you actually verified the vendor record.

## 6. Blocks this supersedes (remove from the main KB on ingest)

Move the procurement facts out of these and into `commfit_buyboard.md`:
`CF-C6-01`, `CF-C6-02`, `CF-C6-17`, `CF-C8-01`, `CF-C8-02`, `CF-C8-03`, and the BuyBoard-contract portion of `CF-C3-08`.

One caution on `CF-C3-08`: it mixes the BuyBoard contracts with **membership associations** (Health & Fitness Association, the apartment associations, TRAPS).
Those memberships are *not* procurement facts — leave them in the main KB (C3), and move only the contract-number facts into the BuyBoard file.

## 7. Ingest operational note (for whoever runs the ingest)

Splitting BuyBoard into its own file changes nothing about retrieval on its own — the ingester chunks by block regardless of file, and every block lands in the same `kb_chunks` table.
The file split buys clean single-owner authoring and a `[source: commfit_buyboard.md]` provenance tag on every BuyBoard chunk; the retrieval win comes entirely from the rules in §2.

**Do not ingest the new file with `--file`.**
`--file` full-replaces the client's entire `kb_chunks` (build-then-swap deletes all prior rows), so ingesting `commfit_buyboard.md` alone would wipe the rest of the corpus and leave the client with only BuyBoard chunks.
Ingest the whole corpus together with `--dir kb/comm-fit/` in a folder that contains **only** the KB files meant to ground the bot — keep assessments, context docs, and this contract out of that folder, or they'll be embedded as knowledge.
