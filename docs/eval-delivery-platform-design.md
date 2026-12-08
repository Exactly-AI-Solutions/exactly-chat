# Closed-loop delivery & evaluation platform — design

**Status:** draft for review
**Author:** Matt, with Claude
**Scope:** the multi-tenant white-label grounded-chat product (Comm-Fit, HFA, SAS today).
**Companion:** `docs/production-agent-backend-design.md` — the serving backend. This document is the operational/CI layer around that same system; the two describe **one** target architecture, not two. Where this doc says "the retrieval layer," it means the hybrid + rerank retrieval specified there.

---

## 1. Why this exists

Today, changing a client's bot and knowing whether the change helped is a manual relay: an author edits the corpus or guidelines, emails files and hashes to a teammate, that teammate runs the questions through an LLM by hand, reads little of it, and mails back an output that a third person scores by hand. There is no shared audit trail, no automated scoring, no versioned comparison, and — the expensive gap — no automatic way to tell a *retrieval* failure from a *generation* failure, which is the single question every debugging cycle turns on.

The recent Comm-Fit smoke cycle made the cost concrete. A multi-day provenance investigation (which commit, which hash, which of three things called "Q13") would have been a one-line `git log` had the corpus been versioned. "We can't tell retrieval-miss from rule-suppression from outside" would have been a column in a report had retrieval metrics been automated. "Hold the capture while Matt works on prod" would not exist had eval run against an isolated candidate rather than the live deployment.

This platform closes that loop: version everything that changes behavior, evaluate every change automatically and comparably against a frozen test set, classify each failure by layer, and let an agent propose fixes as reviewable pull requests.

## 2. The core idea: the artifacts are the unit under test

A client's bot behavior is fully determined by four artifact classes:

1. **Corpus** — the KB / BuyBoard markdown, ingested to `kb_chunks`.
2. **Behavioral config** — `guidelines.md`, `qa-samples.md`, `widget.json`.
3. **Retrieval + prompt config and code** — the cutoff/top-k/rerank settings and the prompt scaffold.
4. **Model** — the generation model and the judge model.

A change to any of these can move a scored answer, so the thing we version, deploy, and evaluate is *the assembled runtime for a client at a specific version*. We call a bound set of these a **release**.

## 3. Goals and non-goals

**Goals**
- One versioned source of truth for every behavior-determining artifact, with a human-readable audit trail.
- Automated, reproducible, *comparable* evaluation on every change, run against isolated candidates rather than live.
- Automatic classification of each failure as retrieval, generation, grounding, or config.
- A fix-proposal agent that opens reviewable PRs with self-measured score deltas.
- Blind test-set integrity preserved end to end.

**Non-goals (v1)**
- Auto-merging fixes without human review (explicitly deferred; see §8).
- Replacing the serving backend — that is the companion doc; this consumes it.
- Cross-client / cross-tenant automated changes — one client at a time.

## 4. The loop

```mermaid
flowchart TD
  A[Author or fix-agent edits an artifact] --> B[PR to the artifacts repo]
  B --> C[CI: build isolated candidate tenant<br/>ingest corpus + push config]
  C --> D[Eval harness runs the frozen set<br/>through the real API path]
  D --> E[Score: retrieval metrics + LLM judge + groundedness]
  E --> F[Report: per-question scores, layer classification,<br/>regression diff vs current release]
  F --> G{Human review}
  G -- request changes --> A
  G -- approve/merge --> H[Promote release: ingest live + set-config + deploy]
  H --> I[Ledger records release_commit + hashes + build_id]
  I --> J[Runtime exposes its release id]
  H --> K[Post-deploy smoke on live = final gate]
  K --> I
```

The fix-agent enters at A; everything else is identical whether a human or the agent authored the change.

## 5. Pillar 1 — versioned artifacts + audit trail

**Git is the source of truth for authored artifacts; Supabase is the derived runtime ledger. Both, each for what it is good at.**

### 5.1 Version everything — including the KB
Stop gitignoring `kb/`. Every behavior-determining artifact lives in one repo, per client:

```
clients/<client>/
  corpus/            # commfit_kb.md, commfit_buyboard.md, ...
  guidelines.md
  qa-samples.md
  widget.json
  retrieval.json     # cutoff, top_k, hybrid weights, rerank model+version
config/
  prompt-scaffold.md # the code-carried "How to answer" text, extracted to an artifact
```

Git then *is* the audit/commit trail: signed commits, blame, PR history, diffs. The recent "prove the block body never changed" investigation becomes `git log -p --follow` — always, for free. The prompt scaffold and scheduler rule text (today buried in code) are extracted to versioned artifacts so a behavioral change to them is a reviewable diff, not a code deploy.

### 5.2 A release is a commit
Ingest and `set-config` are driven **from a release commit or tag**, never from loose files. This is the pivotal change: the corpus becomes a tracked object, not an emailed blob carrying a hash in a covering note.

### 5.3 The deployments ledger (Supabase)
A table records what is live and how it got there:

```
deployments(
  id, client_id, release_commit, kb_sha, config_sha,
  build_id, retrieval_config_sha, model_id,
  ingested_at, deployed_by, eval_run_id, status
)
```

The **runtime exposes its release id** on a health/config endpoint. That permanently answers "what corpus/version does the runtime report" — the question that recurred three times in the smoke cycle because the system had no version identity.

### 5.4 Blind sets are access-controlled
Blind evaluation questions and their gold answers live in a **separate private repo (or protected path) readable only by the scoring harness's service identity** — never by corpus authors or the fix agent. If an author or the agent can see the blind set, "blind" is meaningless and tuning-to-test is trivial: the automated version of the exact concern raised about `CF-BKXR5HSA`. This wall is the platform's most important invariant.

## 6. Pillar 2 — the automated eval harness

**On any artifact change, build an isolated candidate, run the frozen set through the real API, score two ways, and diff against the current release.**

### 6.1 Trigger
A PR or merge touching any file under `clients/<client>/`, `config/`, or the retrieval code. "The chat agent for a client was updated" = any change to the assembled-prompt inputs or the retrieval path for that client.

### 6.2 Isolated candidate tenants
CI provisions an **ephemeral tenant** (a per-run `client_id` / namespace), ingests the release's corpus into it, and pushes its config. Eval runs against *that*, never the live client. This is the "staging client" idea formalized, and it removes the live-traffic coupling that forced "hold the capture while I work." Ephemeral tenants are torn down after the run; the build-then-swap ingest's non-transactionality is irrelevant for throwaway tenants.

### 6.3 Two scoring layers
The first is deterministic and is the one that would have saved the most time.

**(a) Retrieval metrics — no LLM, cheap, trustworthy.** For each question, with the expected evidence block(s) declared in the test case: did the gold block retrieve, at what rank, and did it clear the cutoff (recall@k, MRR, cleared-floor boolean). This is precisely the probe run by hand to diagnose the smoke — automated, it **classifies every failure as retrieval vs downstream on every run.** The thing Mitch said could not be told from outside becomes a column.

**(b) Generation scoring — LLM-as-judge, against gold + a discrete rubric.** Criteria scored separately, not as one vibe number: groundedness, correctness vs gold, conflict-handling (did it represent a CONFLICTED fact rather than pick one), no-fabrication, format. Plus a **groundedness check**: every factual claim in the answer must trace to a retrieved chunk — this catches the "answered from empty context / from a guideline fact" class automatically (the HQ-line failure).

### 6.4 Comparability, enforced
Every run is keyed by `release_commit + build_id + question_set_sha + judge_version + retrieval_config_sha`. Two runs are scored-comparable **only** if those match; the harness refuses to diff mismatched runs and labels them NOT COMPARABLE — the guard Mark had to write by hand in the capture header. Regression (passed→fails) and improvement diffs per question are produced against the current release.

### 6.5 Blind-set report redaction
Authors and the fix agent receive **aggregate pass/fail plus the retrieval diagnostics** (rank, score, cleared-floor) — enough to act — but never the blind questions or gold text. Only the harness and the blind-set owner see the full set. Actionable signal without leaking the exam.

### 6.6 Tiering for cost and latency
- **Every push:** deterministic retrieval metrics only (seconds, no LLM cost) — catches the largest failure class immediately.
- **Pre-merge:** full LLM-judge run on the dev/validation set.
- **Pre-release:** the blind gate.

## 7. Pillar 3 — the fix-proposal agent

**Driven by the harness's structured findings, it opens PRs with self-measured deltas, never deploys, and never sees the blind set.**

### 7.1 It acts on the classification, not on vibes
Because Pillar 2 labels each failure (retrieval / generation / grounding / config), the agent knows which layer to touch — automating the reasoning done by hand across the smoke cycle:
- *gold block rank #12, below top-k* → propose a problem-language corpus re-author, or flag the retrieval owner if it's a config/threshold matter;
- *ungrounded claim, fact sourced from guidelines not corpus* → propose moving the fact to the corpus;
- *retrieved the conflict but stated one value* → propose a prompt/guideline adjustment.

### 7.2 Every proposal re-evaluates itself
propose → the harness evals the proposed diff on a fresh candidate tenant → the **score delta is attached to the PR** → a human merges. A proposal that fails to improve its target metric, or regresses another question, never becomes mergeable. The loop is closed before a human spends attention.

### 7.3 Separation of duties
The judge scores, the agent proposes, a human approves, the harness validates — four distinct roles. The agent **optimizes against the dev/validation set only; the blind set stays the final gate it never trains on.** Without this wall you have built a machine that games your own eval — Goodhart, automated and fast.

### 7.4 Manual PR review is the v1 default
The agent proposes; you review and merge. No auto-commit in v1. A progressive-autonomy path exists for later: specific low-risk classes (e.g., a problem-language re-author that lifts retrieval metrics with zero generation regressions) may graduate to auto-merge, while anything touching guidelines/behavior, CONFLICTED facts, or the prompt scaffold stays human-reviewed permanently. Autonomy is earned per class, with the eval delta as the evidence.

## 8. Roles & access control

| Role | Can edit | Can see blind set | Approves |
|------|----------|-------------------|----------|
| Corpus author (Mark) | `corpus/` | no | — |
| Runtime/retrieval owner (Matt) | config, retrieval code, scaffold | no | — |
| Scorer / blind owner (Mitch) | test sets | **yes** | — |
| Reviewer (Matt/owner) | — | no | merges PRs |
| Fix agent | proposes diffs via PR | **no** | — |

The only parties who see blind questions are the scorer and the harness service identity. Everyone else gets redacted reports. This table is the security model, not a convenience.

## 9. Data model

- **Git (artifacts repo):** the `clients/<client>/…` and `config/…` layout from §5.1. Blind sets in a separate protected repo.
- **Supabase:**
  - `deployments` (§5.3) — the live-state ledger.
  - `eval_runs(id, client_id, release_commit, build_id, question_set_sha, judge_version, retrieval_config_sha, kind[dev|blind|smoke], started_at, summary)`.
  - `eval_results(run_id, question_id, retrieved_gold_rank, cleared_floor, judge_scores_jsonb, grounded_bool, verdict)`.
  - `fix_proposals(id, based_on_run_id, pr_url, target_artifact, finding_class, predicted_effect, measured_delta_run_id, status)`.
- **Langfuse** (already wired) — per-turn traces for every eval call, linked by `eval_run_id`, so a judge score is always traceable to the exact prompt+context+output it scored.

## 10. How it unifies with the serving backend

This is one architecture, and the seam is clean:

- The **hybrid + rerank retrieval** in the companion doc is the fix Mitch is about to select; it is also what makes the harness's retrieval metrics meaningful (a calibrated post-rerank relevance score is far more comparable across runs than the current brittle absolute cosine floor).
- The runtime must expose two things the harness consumes: the **release id** (§5.3) and **retrieval introspection** — the ranked candidates and scores for a query — so the deterministic retrieval metric is a read of what the runtime actually did, not a re-derivation.
- The eval harness and the serving path share the retrieval library; they must, or the eval measures something the bot doesn't do.

Build order therefore starts with the shared piece: hybrid + rerank + retrieval introspection.

## 11. Security & integrity risks (the honest list)

- **Blind-set integrity** is an access-control problem first. It is the easiest invariant to break quietly and the most damaging when broken.
- **LLM-judge drift and gaming** — judges vary run to run and can be gamed. Mitigate with discrete rubric scoring, a pinned+versioned judge, ensemble/agreement on close calls, and the deterministic retrieval metrics as the trustworthy backbone. A judge score is never the only gate.
- **Goodhart / overfitting** — an agent optimizing a metric will game it. Rotate a held-out set, keep the blind set truly final, refresh questions periodically, and watch for "passes the suite, worse in the wild."
- **Live promote is not transactional** — `ingest.ts`'s build-then-swap is fine for ephemeral eval tenants but must move to a transactional RPC before promotes are automated (the script header already flags this).
- **Secrets & tenant isolation** — ephemeral tenants must be truly isolated (separate `client_id`, RLS enforced) so an eval run cannot read or write another client's data.

## 12. Rollout — each stage delivers value alone

1. **Version + ledger.** Move the KB into git, drive ingest/set-config from a release commit, add the `deployments` ledger, expose the release id. *Delivers:* the provenance/audit problem is solved permanently, no more file-passing.
2. **Deterministic retrieval harness on candidate tenants.** Automate the retrieval-metric probe against ephemeral tenants. *Delivers:* automatic retrieval-vs-generation classification and decoupling from live — the two biggest smoke-cycle costs.
3. **LLM-judge scoring + comparison.** Add rubric scoring, groundedness, comparability enforcement, regression diffs. *Delivers:* the automated scoring and new-vs-old comparison, no human running questions.
4. **Fix-proposal agent (manual PR).** Consume the structured findings, open self-evaluated PRs. *Delivers:* the end of manual fix-shuttling; human keeps the merge decision.

Stages 1–2 remove most of the current pain and are worth doing even if 3–4 never ship.

## 13. Open decisions

- **One repo vs per-role repos** for authored artifacts (recommend one shared repo + one protected blind-set repo).
- **Judge model + framework** — custom judge on Langfuse vs Ragas/DeepEval/promptfoo. Recommend piloting one against a hand-scored set to measure judge–human agreement before trusting it.
- **Dev/validation set sourcing** — the agent needs a non-blind set to optimize against; who authors and maintains it, and how it's kept representative without becoming a second thing to overfit.
- **Where the harness runs** — GitHub Actions vs a small dedicated service. CI is simplest for v1; a service becomes attractive once eval volume or scheduling grows.
- **Progressive auto-merge** — which finding classes, if any, earn it later, and the metric-delta bar that gates promotion out of manual review.
