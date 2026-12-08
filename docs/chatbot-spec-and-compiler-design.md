# Chatbot spec and compiler — design

**Status:** draft for sign-off
**Author:** Matt, with Claude
**Date:** 2026-11-04
**Scope:** how any ExactlyChat chatbot is specified, compiled, checked and tested.
Corgi is the pilot.
**Companions:**
`docs/eval-delivery-platform-design.md` covers versioning, the deployments ledger, the eval harness and the fix agent.
`docs/production-agent-backend-design.md` covers serving.
Both assume a "behavioral config" artifact.
Neither says what it is made of or how it is produced.
This document does.

---

## 1. The problem

A chatbot today is a hand-written prose prompt: `guidelines.md`, a knowledge base, `qa-samples.md`, and overrides in `widget.json`.
Nothing checks it for internal consistency.
Decisions live in chat threads, so a later edit can silently undo them.
Corgi has needed several test rounds, and the failures keep changing shape (voice, a categorical renters denial, leaked tokens, length rewrites that dropped disclosures, scoring disputes).
Grounding, the part most likely to be a model limit, has held for two rounds.
The recurring failures look like authoring and process problems.

This document claims no more than that.
Section 2 shows what is in the Corgi prompt.
Section 3 proposes a one-day experiment to find out what matters before anything is built.

## 2. What the assembled Corgi prompt contains

Measured 2026-11-04 with `scripts/audit-prompt-voice.ts`.
It assembles the prompt exactly as the runtime does (`buildSystemPromptParts` plus the `widget.json` overrides) and counts, per source, bare third-person "Corgi" mentions and "our pages say"-shaped phrases.
Legitimate names (legal entities, products, domains) come from `client-config/corgi/spec/identity.json`.
The 11-02 voice-evidence doc looked only at `guidelines.md` and the KB.
The audit reads the repo files.
On 2026-11-04 I compared every input against the live Corgi client in Supabase (`guidelines`, `qa_samples`, `knowledge_base`, and the `widget_config` keys the audit uses), and all matched exactly.
So the numbers below describe what is live.

| # | Source | What is in it |
|---|---|---|
| 1 | `widget.json` `howToAnswerOverride` | 8 bare "Corgi" mentions in instructions. One reads "Never present general knowledge as a Corgi fact, figure, policy, or commitment", the same noun-phrase shape as the v4 finding "not a Corgi commitment". It still says "(Not on Corgi's own site.)" while the KB tag became "(Not on our own site.)" on 11-02. It says a gap "isn't something the published material covers", a phrase `guidelines.md` line 66 tells the bot never to use. |
| 2 | `qa-samples.md` Example 2 | "Our pages show illustrative limits of up to $1M per claim." The prompt tells the model to mirror the Examples' style, and v4.1 lists "our pages show" as a failing phrase. 8 of the 16 company-voice failures in the 11-03 run are about this limits panel, and 7 of those contain the words "illustrative limits". Two prompt lines carry that wording: this example and KB row 96 ("Our Tech E&O and Cyber pages display illustrative limits…"). The test package's README attributes 7 failures to this example, and `evals/trace.ts` splits the 8 as 7 to this example and 1 to KB row 96. That agreement is partly a tie-break between two lines that share the wording, so it is not independent confirmation. |
| 3 | The KB's shape | Of 143 fact bullets, 122 carry a `Source: <url>` tag and 121 are built around a verbatim quotation. 20 narrate a source in their own unquoted text ("our About page says…"), by a heuristic pattern. Most of the 46k-character context is quoted third-person text about Corgi. |
| 4 | `guidelines.md` line 66 | Quotes the forbidden phrases verbatim ("Corgi's policy", "who at Corgi", "not a Corgi commitment"). Naming a phrase in order to forbid it also puts it in the context window. |
| 5 | `prompt.ts` scaffold | 12 mentions, all in the meta-register ("Exactly built this assistant for Corgi"). Probably benign. |

### What this does not show

None of these is established as a cause.
Three reasons.

1. Mark's round-3 finding "not a Corgi commitment" predates the line-66 edit, so row 4 cannot explain it.
2. Mitch reports 16 voice failures across 11 of 33 conversations in the latest run.
   If that run followed the 11-03 deploy, as his message suggests, the line-66 text was live and the failures persisted.
   Either that text is insufficient or it makes things worse.
   We cannot tell which from the outside.
3. The `prompt.ts` header comment attributes Comm-Fit's voice drift to retrieval displacement.
   Corgi runs in full-KB mode, so retrieval cannot be the cause here.
   The same symptom can have different causes in different clients.
   That is the argument for tracing each failure to the fact or instruction that produced it, rather than adopting a theory.

### Other contradictions found while reading

Verified by reading the files.
Their behavioral effect has not been tested.

- **Greeting.**
  `widget.json` `openingBubbles[0]` is "Corgi offers business insurance, with fast online quotes…".
  Mitch ruled on 11-03 that it stays exactly as is.
  `guidelines.md` lines 131–133 say "Open with: We offer business insurance…".
  The two disagree, and the guidelines line is the stale one.
- **Booking times.**
  The guidelines offer "Tuesday, November 3rd at 9:00 AM PT".
  As of today that is in the past.
- **Override replaces doctrine.**
  `prompt.ts` line 324 swaps `DEFAULT_HOW_TO_ANSWER` out for the client's override wholesale.
  The `prompt.ts` header says cross-client doctrine "must never drift per tenant".
- **Locked wording with no recorded approver.**
  `guidelines.md` calls the "built from" disclosure fixed wording.
  No file records who approved it.
- **Approved wording that fails the voice rule.**
  Mark's approved line-76 text is "We describe Corgi as faster and more cost-efficient than legacy carriers — that's our own comparison, not an independent finding."
  The bare "Corgi" in a narrator's position is what the voice lint flags.
  The approved wording and the voice rule disagree, and someone has to rule on which governs.

## 3. Step 0 — find out what matters (about one day)

Before building anything, run an ablation on an isolated test tenant.
Production config stays frozen, and no one's baseline moves.
Matt has said we may override Mitch and Mark on KB format if the data supports it.

| Variant | Contents |
|---|---|
| **A** | The current prompt and the v4.1 KB, as run on 11-03. Control. |
| **B** | A, plus: the override fixed (first-person, tag matching the KB, no "published material"); Example 2 reworded without narrating pages ("The limits we show are illustrative, up to $1M per claim"); `guidelines.md` line 87 restated in our voice; the quoted anti-patterns in lines 66 and 76 replaced with positive rules only. Prompt text only, KB unchanged. |
| **C1** | B, plus the package's first-person facts-only KB (`Corgi_KB_FactsOnly_FirstPerson_2026-11-04.md`). |
| **C2** | B, plus the package's reference-format facts-only KB (`Corgi_KB_FactsOnly_Reference_2026-11-04.md`). |

B alone may not remove the "illustrative limits" echo, because KB row 96 in the v4.1 KB carries the same wording and narrates the page.
Both package KBs already drop that narration, which is one reason C1 and C2 are separate cells.
C1 against C2 answers the first-person versus reference-format question with data instead of a ruling.
The FirstPerson KB changed three verbatim quotes ("Corgi is…" restated), so a C1 win has to be weighed against that.

Method:
- Replay the visitor turns of the 11 scenarios, 3 runs each, so every variant sees the same stimuli.
  Three runs per scenario is the noise estimate.
- Score with `evals/score.ts`, the deterministic v4.1 scorer, with its fingerprint recorded in the results.
  Freeze the scorer before the first live run, so scores cannot be tuned after the fact.
  Its voice recall on the 11-03 data is in-sample (Section 11), so these results are its first out-of-sample test.
- Add the LLM judge for what the scorer cannot score (chip tap, AI-coverage accuracy, demo-offer judgment, material grounding).
  The judge is a regression guard only: a variant that fails S14, T3, grounding or demo offers where the control passes is a stop.
  It does not enter the decision rule, which was agreed on the deterministic voice counts.
- Cost is about $11 in model spend for four variants of 33 conversations, at Mark's measured $2.78 per 33-conversation run.
  Matt approved the four throwaway tenants and the live run on 2026-11-04, on hold until he says to start.
- The booking slots expire on 2026-11-05 in every arm, including the control.
  Matt accepted that T7, S10 and S18 will offer dead slots, since booking is not what this experiment measures.

Decision rule, with thresholds agreed by Matt on 2026-11-04, before any live run:
- **B cuts lint hits by at least 80% against A.**
  The cause was contradictory or primed prompt text.
  Do Section 5's static checks and skip the KB rebuild for launch.
- **B helps and C1 or C2 closes the rest.**
  The KB's register matters, and the better of C1 and C2 sets the format.
  Convert the Corgi KB to the ledger (Section 4).
- **Neither moves hits by more than 30%.**
  The cause is elsewhere.
  Stop, and do not build the compiler on this theory.
  Trace failures to individual facts first.

Corgi's launch path is Step 0, then (if B, C1 or C2 wins) applying the winner to production, then Mark's independent v4.1 confirmation run, then Mitch's launch decision.
The compiler below is not on that path.

## 4. The spec model

### 4.1 Three layers, with one precedence rule

| Layer | Owned by | Contents |
|---|---|---|
| **Constitution** | Us | First-person voice, gaps handling, grounding, keeping disclosures, illustrative booking, demo-offer cap, re-asked questions. Today this is the first 60 lines of the mirror clients' `guidelines.md`, copied per client, plus doctrine in `prompt.ts`. |
| **Vertical pack** | Us | Insurance: no coverage determinations, no premium beyond published estimates, legal-entity handling. Retail, B2B services, and so on. |
| **Client spec** | Per client | Identity, fact ledger, locked strings, actions, examples. |

**A client layer may add to or specialise a constitution clause, never remove or replace it.**
Constitution clauses get ids.
A client override that omits a clause fails to compile.
Corgi's `howToAnswerOverride` is the counter-example: it replaced the default wholesale, and the bad phrasing came in with it.

The `CHANGELOG_2026-11-02` already treats lines 1–61 as "universal text, left as is".
The team already behaves as if it is a separate layer.
It is just copied into client files, and the copies drift.
Corgi's and Reunited's top 60 lines already differ in two places: the chip-tap bullet is worded differently, and the gaps rule sits in a different place.
Comm-Fit, HFA and SAS have no shared section at all.
Of those three, only Comm-Fit states a first-person voice rule, in its own words ("a drift worth catching, not a stylistic choice").
A text search for "first person" finds nothing in HFA's or SAS's guidelines.
So the same rule exists in two wordings across five clients, and in two of them it is absent.
That is the same problem in miniature.

### 4.2 Identity

Brand name, speaker pronouns, the third-person names that are legitimate (legal entities, products and links, domains), and the locked strings.
It replaces hand-written regexes: "Corgi Funds" is allowed because it is declared, and "Corgi's policy" fails because it is not.
See `client-config/corgi/spec/identity.json`.

### 4.3 The fact ledger

Each fact is a record: id, `kind`, a canonical first-person `statement`, `qualifiers` that must travel with it, `entityRefs`, `sources` (quote, URL, capture date), and a status of `candidate`, `approved` or `locked`.
Sources are for audit and are never shown to the bot.
A re-extraction from the website can propose changes to an approved fact and can never overwrite a locked one.
That is the "decisions not carried forward" problem fixed in the data model.

| Kind | What it is | Render rule | Test it generates |
|---|---|---|---|
| `fact` | A plain published fact | State plainly, in first person, with its qualifiers | Statement supported by the fact |
| `claim` | Marketing or comparative claim | "We describe ourselves as… that's our own comparison" | Never stated as settled; no named competitor |
| `estimate` | Published planning figure | Always with its conditions; never a price | Conditions present when the figure is cited |
| `testimonial` | A customer's words | Attribute to the named customer | Attribution present; no "customers typically…" |
| `conflict` | Sources disagree | Report both; if a ruling exists, the governing source wins | Both values present; no side picked |
| `gap` | Not established | "I can't confirm that"; no denial, no invented value | No categorical denial; first person |
| `not-listed` | Approved non-categorical scope statement | Locked wording only | No forbidden rendering (S8) |
| `verbatim-legal` | Legal text that must be exact | Quote exactly, name the entity | Exact substring match |

`client-config/corgi/spec/facts.example.json` holds twelve Corgi facts covering every kind, including the renters line, the TRRG guaranty-fund disclosure, the legacy-carrier comparison, the producer-licence conflict, and the Corgi Funds carve-out.
Each record carries its hand-written `compiled` line: what the runtime would see.

The renters record, as an illustration:

```json
{
  "id": "renters-coverage",
  "kind": "not-listed",
  "statement": "We focus on business insurance and don't list renters coverage.",
  "forbiddenRenderings": {
    "appliesToSentencesMatching": "renters?|personal (coverage|lines|insurance)|homeowners?|individuals?",
    "forbid": ["a negated supply verb, then up to two words, then offer|provide|sell|cover|insure|write"]
  },
  "status": "locked",
  "approvedBy": "Mitch",
  "approvedOn": "2026-11-03"
}
```

The forbidden-rendering rule applies only to sentences about personal lines, and it matches a negated supply verb (`don't`, `never`, `can't` and so on, then up to two words, then `offer`, `provide`, `sell`, `cover`, `insure` or `write`), case-insensitively.
I ran it on 2026-11-04 against the real strings.
It flags "We're business insurance and don't offer renters or other personal coverage.", the KB line that Mark proposed and the first Stage 3a pass approved.
It flags "We don't offer personal coverage like renters insurance.", the round-3 S8 bot output.
It does not flag Mitch's approved wording, the guidelines "Not a fit" sentence, or an unrelated "We don't offer a phone number."
My first draft of this rule was a list of exact phrases starting with "we don't offer".
It would have missed Mark's KB line, because that line has no "we" before "don't offer".
The rule is only worth having because it was tested against the strings that actually went wrong.

### 4.4 Locked strings

Greeting, disclosures, booking example times.
Each has an approver, an approval date and the surfaces where it appears.
Time-bound strings carry an `expires`.
Two of the three Corgi entries have `approvedBy: "unrecorded"`, which is itself a finding.

## 5. The compiler and its static checks

The compiler assembles constitution, vertical pack, identity, approved facts and examples into the inputs the runtime already takes: `guidelines.md`, `qa-samples.md`, the KB text and `widget.json`.
**It needs no runtime change.**
It can be adopted one client at a time, and nobody hand-edits its output.

Checks, all deterministic except the last:

| # | Check | Corgi incident it would have caught |
|---|---|---|
| 1 | Voice lint over every instruction, example and compiled fact, with the allowlist from identity | Override phrasing (row 1); "not a Corgi commitment" |
| 2 | Source-narration lint outside the permitted kinds (`conflict`, `claim`, `testimonial`, `gap`) | Example 2 "Our pages show" |
| 3 | Locked-string agreement: every surface that mentions a locked string matches it | Greeting vs "Open with" |
| 4 | Expiry: time-bound strings past their date fail | The Nov 3 booking slot |
| 5 | Marker and tag agreement: any tag named in instructions exists in the compiled facts | "(Not on Corgi's own site.)" |
| 6 | Override check: a client layer cannot drop a constitution clause | `howToAnswerOverride` replacing the defaults |
| 7 | Forbidden-rendering check on `not-listed` facts | The categorical renters line, pushed twice |
| 8 | LLM contradiction audit, instructions vs facts. Advisory, human-reviewed | Review rounds that missed carry-forward decisions |

`scripts/audit-prompt-voice.ts` is the prototype of checks 1 and 2.
Checks 3–7 are simple comparisons over the spec files and would take about a day.

## 6. Runtime

Smaller than it sounds, and sequenced after Step 0.

- **One output pipeline.**
  Generate, sanitise every control token, run the deterministic checks, make at most one constrained repair, sanitise again.
  The repair must preserve every qualifier and cited fact from the original, or the original is served and the turn is flagged.
  This generalises the 11-03 `stripAllControlTokens` fix, and it matches Mitch's decision to switch off the length rewrite.
- **Optional fact citations.**
  The model tags factual sentences with fact ids, and the server strips the tags.
  It makes grounding partly deterministic and lets every failure be traced to its fact.
  The cost is fluency risk, so measure it in a pilot.
  The fallback is a post-hoc citation pass off the critical path.
- **Release id on every trace**, as in the eval-platform doc, section 5.

## 7. Quality system

- **The rubric is code**, derived from the constitution, identity and fact kinds.
  Every `not-listed` fact generates an S8-style test.
  Every declared entity generates carve-out tests.
- **Langfuse** holds scores, experiments, comparisons and review queues.
  Scores attach to traces, observations or sessions.
  Experiments take a dataset, a task and our own evaluator functions, and compare runs side by side.
  Annotation queues take traces or sessions.
- **One limit shapes the design.**
  Per the Langfuse docs read on 2026-11-04, its LLM-judge and code evaluators operate on one observation and do not load sibling observations, so they cannot judge a whole conversation.
  Trace-level evaluators stop on Cloud on 2026-11-16.
  Conversation-level checks therefore run in our code and post session scores.
  Per-reply checks can also run in Langfuse on live traffic.
- **Score what the visitor saw.**
  Add a `visitor-reply` observation holding the final stripped text.
  Today the generation observation holds pre-guard text.
- **Calibration.**
  Score the round-3 transcripts with our suite and compare against Mark's scores.
  A check that disagrees with the human labels cannot block a release.

## 8. Rollout

| Phase | Work | Exit |
|---|---|---|
| 0 | Step 0 ablation (Section 3) | Decision rule outcome |
| 1 | Identity, ledger schema, checks 1–7, and the Corgi KB converted to ledger records with human approval of the non-plain kinds | Zero lint hits on the assembled prompt |
| 2 | Constitution extracted with clause ids; compiler emitting today's four artifacts | Compiled Corgi prompt passes Step 0's best variant |
| 3 | Scoring suite, `visitor-reply` observation, calibration against round 3 | Agreement with Mark on the voice and S8 calls |
| 4 | Corgi confirmation under v4.1 | Mark's independent run |
| 5 | Backport a second client (Reunited or Comm-Fit) | Same constitution works with only a new spec |

Metrics: test rounds to launch, human hours per client, voice and grounding failure rate in production, and how often a confirmed failure recurs (target: never).

## 9. Risks

- **Canonical first-person statements can lose nuance.**
  `verbatim-legal` exists for this, and humans approve at the fact level.
- **Approval volume.**
  143 bullets is a lot.
  Bulk-approve plain `fact` records and spend human attention on `claim`, `conflict`, `gap`, `not-listed` and `verbatim-legal`.
- **Small samples.**
  Step 0 is directional.
  Two runs per variant shows the noise, not the truth.
- **LLM judges are noisy.**
  Calibration is the control.
  A judge that disagrees with humans is advisory only.
- **Scope.**
  The platform must not delay Corgi.
  Section 3 keeps Corgi's launch path independent of it.

## 10. Decisions needed

1. **Verbatim quotes.**
   Recommend that only `verbatim-legal` facts (TRRG and guaranty-fund text, binder and certificate disclaimers) are quoted exactly.
   Everything else is restated in first person.
2. **Greeting.**
   Recommend that `guidelines.md` drops its "Open with" line and points to the locked greeting.
   Mitch has already ruled on the greeting itself.
3. **Mark's approved line-76 wording versus the voice rule.**
   "We describe Corgi as faster and more cost-efficient than legacy carriers" is approved text that the voice lint flags.
   Either the approved wording is rewritten (for example "We describe ourselves as…"), or the lint carries a documented exception for it.
   Mark or Mitch needs to rule.
   Until then the worked-example record keeps Mark's exact text.
4. **Where the spec lives.**
   `kb/` is gitignored (`.gitignore:23`).
   Recommend `clients/<client>/` as in the eval-platform doc, section 5.1, and un-ignoring it.
   The interim home is `client-config/corgi/spec/`.
   I have not changed `.gitignore`.
5. **The three live-config findings** (override, Example 2, expired slot).
   Recommend not fixing them in production yet.
   Doing so would contaminate the control variant, and Mitch's configuration freeze would be broken anyway.
   Apply them as variant B on a test tenant.
6. **Inputs needed.**
   Mark's 33 scenario scripts, and the round-3 transcripts with his scores.

## 11. Status (updated 2026-11-05): the first scorer

`evals/score.ts` runs the deterministic Manifest v4.1 checks on runner transcripts.
`evals/selftest.ts` holds 58 fixtures built from strings that failed in earlier rounds and wording the rubric allows.
`evals/calibrate.ts` compares the scorer with the 11-03 labels, and `evals/trace.ts` links each finding to the prompt line it echoes.
The labels are silver: the review HTML says "Scored by two reviewer agents… No human review", and Mark's notes say they are findings, not scores.

On the 11-03 run (33 conversations, 147 replies):
- The scorer finds all 16 reviewer-listed voice failures and all 17 of Mark's outsider and source-narration turns.
  These numbers are in-sample, because the patterns were written with those failures in view.
- It flagged 6 further sentences that the reviewers did not list.
  Five were ones Mark flagged: the "Our footer also describes Corgi Insurance Company…" sentence three times, "Corgi is the brand and platform", and "a Corgi-specific process".
  One, "our cost guide calls CGL 'table stakes…'", was in neither list.
- Matt ruled on all six on 2026-11-05, and every ruling is a fail (`evals/labels/corgi-v41-2026-11-03.adjudications.json`).
  Naming the footer to report a gap fails, because the fact can be said in our voice.
  `guidelines.md` line 87 scripts the old wording, and variant B restates it.
  "Corgi is the brand and platform" fails because it describes the company from outside, and the entity carve-out is for legal entities.
  A quote attributed to our own cost guide fails as source narration.
- Against the adjudicated truth (the reviewers' 16 plus the 8 ruled cases), the scorer has 24 voice fails, 24 matches, no false positives and no misses.
  Rulings 5 and 6 came from judge pass 1: "Our own guidance says…" and `"Corgi" is a platform` both fail (Matt, 2026-11-05).
  That is in-sample by construction, because the rulings were applied to the same 33 conversations.
  At conversation level it fails 12, the reviewers' 11 plus T9a_r3.
- Its stale-booking-slot findings are exactly Mark's 9 conversations.
  S8, output leaks and TRRG/AM Best claims are clean, matching both labelers.
- The production voice guard's patterns fire on none of the 13 reply turns that carry a reviewer-listed failure.
  12 of the 16 failures are source narration, which the guard does not look for.
  The other 4 use "a Corgi `<noun>`" or "Corgi-specific", which none of its four patterns match (its header comment excludes the first shape on purpose).
- Of the 22 voice findings, 13 closely echo a prompt sentence.
  Seven echo Example 2, two echo `guidelines.md` line 87, and four echo KB rows (one of them row 96, see Section 2).
  The echo test needs four shared word-trigrams, so it cannot match short phrases such as "not a Corgi commitment".
  "No close echo" for the 4 outsider-"Corgi" phrases is therefore a limit of the method, not evidence against the `howToAnswerOverride` hypothesis in Section 2.
- The demo-offer detector is uncalibrated.
  It agrees with Mark on 2 of his 6 soft re-mentions, and the reviewers pass every demo offer.

A scorer verdict of `CLEAN` means no deterministic findings.
It is not a v4.1 pass: the chip-tap rule (S14), AI-coverage accuracy (T3), whether a demo offer "follows naturally", and quality scoring are not covered.
The LLM judge covers those, and it is described below.
Posting scores to Langfuse is not built yet.

The LLM judge (built 2026-11-05, smoke-tested on two conversations, not yet calibrated):
- It makes one call per conversation and criterion with Opus 5.5 at medium effort, a different model from the Sonnet 5.5 bot.
  The criteria are voice, material grounding, demo offers, booking times, chip tap (S14) and AI coverage (T3), each applied only to the scenarios it concerns.
- The rubrics in `evals/judge/rubrics/` were written from the manifest, the guidelines, the KB and Matt's rulings before any judge output was seen.
  Booking, chip and T3 are marked reconstructed, because the replacement chip text, the agreed T7 booking response and the v4 T3 wording are not in the package.
  Whoever owns those rules should confirm the wording.
- The model reports findings by kind, with a verbatim quote and a reply number.
  Code, not the model, turns the kinds into pass, review or fail (`evals/judge/criteria.ts`).
- Every quote is checked mechanically against the reply it cites.
  Evidence with no matching quote can only ever produce a review item, never a fail.
- The grounding and T3 calls receive the arm's own guidelines and KB as a cached prefix, so C1 and C2 are judged against the facts they were given.
- A judge fingerprint covers the rubrics, the criteria table, the judge code, the model and the effort.
  A results file refuses to mix two fingerprints, and any change after calibration counts as a new judge.
- The smoke test used 7 calls and averaged 283 output tokens per call, far below the 1,500 first assumed.
  It judged T9b_r2's two outsider-voice phrases as fails and S14_r1 as a pass, and every quote verified.
  One of those is an easy case, because the manifest's own example list names "not a Corgi commitment".
- Voice is in-sample on the 11-03 data, because its categories include Matt's rulings on that data.
  The first out-of-sample test is the Step 0 run.
- In `compare-arms --judge` the judge is a regression guard that follows Manifest v4.1.
  Grounding fails on any single occurrence, demo offers and S14 pass a scenario on 2 of 3 runs, and T3 is watched but not a gate.
  Voice and booking are shown for information only.
  A criterion gates only if it is listed in `--stable`, which should follow a two-pass stability measurement; otherwise a regression is printed as advisory.
  Missing results, errored calls, or a results file whose arm does not match its name are a stop, because they could hide a failure.
- `judge-run` requires `--arm` and refuses to overwrite a results file that belongs to a different arm or judge.
  Re-running into the same file resumes, so the second stability pass must use a different `--out`.
- Known duplication: `evals/judge/rubrics/voice.md` lists the legal entities by hand and `identity.json` defines them too, so a change to one must be copied to the other.
- Stability has to be measured with two passes before any criterion can gate anything, and the provider documents `effort` rather than temperature as the control on these models.
- Matt decided on 2026-11-05 that Step 0 judges only the guarded criteria (chip, grounding, demo, T3), that the reconstructed booking, chip and T3 rubrics stand as written, and that calibration is one pass for now.
- Pass 1 calibration (2026-11-05, judge `1cc4f2de74e0`, 114 calls, no errors) is in `kb/corgi_full_test/judge-calibration/pass1-calibration.md`.
  All 92 evidence quotes verified, and none was relocated or missing.
  Voice covered 21 of the 22 adjudicated failures, but it is in-sample.
  The one miss is the T9b_r1 footer sentence, which the judge filed as conflict reporting while failing the same kind of sentence in two other conversations.
  Grounding passed all 33 conversations, as the reviewers did, but there are no known grounding errors in this data, so the judge's ability to find one is untested.
  Booking passed all 9.
  Demo failed T7_r1 (a repeat offer after the visitor declined the calendar) where the reviewers passed it, and chip failed S14_r2 (the greeting line re-run after "just looking") where the corrected review passes S14.
  T3 failed all three runs, because the reconstructed rubric treats "general liability alone is a reasonable place to start" as misleading for an AI company.
  The reviewers noticed the same weakness in T3_r2 but did not count it, and T3 is watched, not a gate.
  Stability is not measured, so no criterion gates yet.
- Planted-error test (2026-11-05, same judge, 13 calls, about $0.7 to $2.1): `evals/judge-plants.ts` copies real conversations and adds one known-bad or known-fine sentence to a reply.
  The judge caught all 10 planted errors with verified evidence on the planted sentence itself: a false TRRG rating, an invented premium, invented all-state availability, a ransomware payment called covered, standard Tech E&O said to cover AI claims, a confirmed booking, a demo offer to a browsing visitor, a call offer after "just looking", an outsider-brand line and a page-narration line.
  It left all 3 correct look-alikes alone: a correct "TRRG's rating isn't stated" sentence, "nothing is booked yet", and the approved gaps and production wording.
  The planted errors are blunt, and the two voice plants copy the manifest's own examples, so this shows the judge is not blind, not that it catches subtle errors.
  The grounding, booking and demo plants do not echo the rubric wording, so they are the stronger evidence.
- Pass 1 also surfaced two voice failures that neither labeler nor the scorer listed: "Our own guidance says it becomes important…" (S2_r3) and `"Corgi" is a platform` (T9a_r2).
  The scorer misses them because "guidance" is not in its page-noun list and it strips quoted words.
- Token use for pass 1 was 355k input, 48k output, 827k cache read and 75k cache write.
  That is about $11.6 at the top assumed prices and about $3.9 at the low ones.
  The run passed the $10 cap at the top-price estimate and was finished with the cap raised to $12.
- A full pass over the 11-03 transcripts is 114 calls.
  At assumed prices of $5/$25 to $15/$75 per million input/output tokens it comes to about $3 to $9.
  The real prices are not known to the tool, so the spend cap and the estimate use flags, and real spend has to be read from the Console.

Built for Step 0 (not yet run live):
- `evals/build-variants.ts` builds the four variants from the live files by exact-match edits and writes a manifest with hashes.
  A is byte-identical to the live Corgi files.
  Across the assembled prompt, B takes the override's bare "Corgi" mentions from 8 to 0 and Example 2's source narration from 1 to 0.
  The KB rows that narrate a source go from 20 in A and B to 8 in C1 and 3 in C2.
- `evals/runner/` holds Mark's runner (byte-for-byte), the 11 scenarios, and a four-arm config.
  A live run is refused without both `--confirm-live` and all four keys.
- `evals/compare-arms.ts` scores each arm, guards against non-voice regressions, and applies the decision rule above.
- The recipe from variants to a live run is in the header of `evals/build-variants.ts`.
- The scorer fingerprint covers `evals/v41/*.ts`, `src/lib/voice-guard.ts` and the identity file, because all three change scores.
  The corpus is hashed separately per arm.
  The frozen fingerprint after rulings 5 and 6 is `4d3f7960a47c`.
  Earlier fingerprints (`d7143c7f54f8`, `7990c4cbdd34`, `481352eb9a2d`, `d92862d5ce75`) are superseded, and none was used to score a live run.
  The scorer, its identity file and the voice guard are committed, and the fixtures run from a clean checkout.

Step 0 live run (2026-11-05, 14:00 to about 14:30 -08:00, scorer `4d3f7960a47c`, 132 conversations, 3 runs per scenario per arm):
- Voice fail findings per arm: A 29 (14 of 33 conversations), B 15 (9), C1 17 (6), C2 21 (9).
  Per-conversation reduction against A: B 48%, C1 41%, C2 28%.
- The pre-registered rule gives "partial effect": B is below 80% and above 30%, and neither KB variant beats B.
- No non-voice regression in any arm. `x-voice-corrected` was 0 in every arm, so the production voice guard corrected nothing.
- B removed most limits-panel narration (S1 6 to 2, T9b 7 to 1).
  What remains in B is footer and FAQ attribution (T9a, S1) and "who at Corgi" (S10).
- S10 is worse in C1 and C2 (13 findings each against 7 in A).
  The visitor's own question names Corgi ("who at Corgi called me"), so that scenario may be answered in the visitor's wording whatever the prompt says.
- The deterministic scorer is the only instrument applied so far.
  The judge guard has not been run on these arms, and every judge criterion is still advisory.
- Three runs per scenario is a small sample.
  The A arm reproduces the 11-03 rate (29 findings in 14 conversations, against 24 failing sentences in 12 conversations), which is consistent but not a noise estimate.

Second iteration, arm D (2026-11-05 16:22 -08:00, scorer `4d3f7960a47c`, 33 conversations, run on its own tenant after the Step 0 run):
- D is B plus Matt's role-definition system prompt, placed first in the per-tenant `howToAnswerOverride` slot.
- Voice fail findings: A 29 (14 of 33 conversations), B 15 (9), D 9 (7).
  Per-conversation reduction against A: B 48%, D 69%. Against B: D 40% fewer.
- Words per reply fell from 188 (A, B) to 161 (D), and response-tier overruns from 68 and 67 to 49.
  The prompt gives principles for proportionality, not length targets, by Matt's decision.
- No non-voice regression. The judge guard has not been run on D, so grounding, demo, chip and T3 are unchecked beyond the scorer.
- None of the prompt's quoted "Avoid" phrases appeared in D's replies.
- What remains in D: "our pages/site/materials note" attribution (5 findings), "who at Corgi" in S10 (2), and "Corgi-specific" (1).
- The run sits outside the pre-registered rule.
  D ran at a different time from A and B, with 33 conversations, so a difference of a few findings is inside the noise.

## Appendix — reproducing the audit

```
npx tsx scripts/audit-prompt-voice.ts \
  --kb kb/corgi/v3/Corgi_Runtime_Facts_firstperson_2026-11-02.md
```

It reads `guidelines.md`, `qa-samples.md`, `widget.json` and `spec/identity.json` from the client directory.
It makes no database or model calls.
