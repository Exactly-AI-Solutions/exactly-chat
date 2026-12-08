-- 2026-10-31, Mitch's evidence-continuity fix for Hybrid's false retractions
-- (6 scenarios in kb/corgi/hybrid_test/results/Corgi_Hybrid_Retraction_
-- Evidence_2026-10-31_1031.md). A compact per-conversation ledger of
-- retrieval-only facts the model has explicitly marked as relied-upon, so a
-- later turn whose retrieval doesn't return that passage again doesn't read
-- as "unsupported" and get walked back. See src/lib/evidence-ledger.ts.
alter table conversations
  add column if not exists established_facts jsonb not null default '[]'::jsonb;
