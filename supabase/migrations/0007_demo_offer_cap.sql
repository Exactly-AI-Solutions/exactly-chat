-- ---------------------------------------------------------------------------
-- Server-side cap on unsolicited demo offers (2026-10-30, Mitch's demo-offer
-- limit — Corgi). One running counter per conversation, incremented only when
-- the model's reply both offers a demo AND wasn't solicited by the visitor
-- (self-reported via the [[UNSOLICITED_DEMO_OFFER]] token — see
-- src/lib/demo-offer-guard.ts). Read before generating (to tell the model the
-- cap is already used) and written after (atomically, via the RPC below, so a
-- retried/duplicate request can't double-count).
-- ---------------------------------------------------------------------------
alter table conversations
  add column if not exists unsolicited_demo_offers int not null default 0;

create or replace function increment_demo_offer_count(
  p_conversation_id uuid,
  p_client_id       uuid
)
returns int
language sql
as $$
  update conversations
  set unsolicited_demo_offers = unsolicited_demo_offers + 1
  where id = p_conversation_id and client_id = p_client_id
  returning unsolicited_demo_offers;
$$;
