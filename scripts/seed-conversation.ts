/**
 * Seed a conversation with a pre-written history, for test scenarios that
 * must continue from a standardized prior exchange (e.g. Reunited A/B/C/D
 * test, scenario 11 — "questions after booking," which needs an identical,
 * neutrally-written history across all four configs, not whatever a live run
 * happened to produce). Offline, Exactly-operated.
 *
 *   npm run seed-conversation -- --client <client_id> --messages <path.json>
 *   npm run seed-conversation -- --client <client_id> --messages <path.json> --update <conversation_id>
 *
 * <path.json> is an array of { "role": "user"|"assistant", "content": "..." }
 * in order. Without --update, prints a brand-new conversation's id — pass
 * that as `conversationId` on the first POST /api/chat call that continues
 * the scripted history. With --update <conversation_id>, re-seeds an
 * EXISTING conversation in place instead (e.g. the script text changed but
 * the id was already handed out): deletes every message currently on that
 * conversation — including anything appended after the original seed, since
 * a stale continuation against the old script text is invalid anyway — and
 * replaces them with the new history, same conversation_id.
 *
 * Inserted with explicit, strictly increasing `created_at` timestamps (10s
 * apart, ending just before now) rather than relying on insert order, since
 * `listMessages` orders by `created_at` and a same-millisecond default would
 * make ordering nondeterministic.
 */
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable: ${name}`);
  return v;
}

function parseArgs(): Record<string, string | undefined> {
  const args = process.argv.slice(2);
  const out: Record<string, string | undefined> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      out[a.slice(2)] = args[i + 1];
      i++;
    }
  }
  return out;
}

type SeedMessage = { role: "user" | "assistant"; content: string };

async function main(): Promise<void> {
  const args = parseArgs();
  const clientId = args.client;
  const messagesPath = args.messages;
  const updateConversationId = args.update;
  if (!clientId || !messagesPath) {
    console.error(
      "Usage: npm run seed-conversation -- --client <client_id> --messages <path.json> [--update <conversation_id>]",
    );
    process.exit(1);
  }

  const raw = JSON.parse(await readFile(messagesPath, "utf8"));
  if (!Array.isArray(raw) || raw.length === 0) {
    console.error("messages file must be a non-empty JSON array of { role, content }");
    process.exit(1);
  }
  const messages: SeedMessage[] = raw.map((m: unknown, i: number) => {
    const obj = m as { role?: unknown; content?: unknown };
    if (obj.role !== "user" && obj.role !== "assistant") {
      throw new Error(`messages[${i}].role must be "user" or "assistant", got ${JSON.stringify(obj.role)}`);
    }
    if (typeof obj.content !== "string" || !obj.content.trim()) {
      throw new Error(`messages[${i}].content must be a non-empty string`);
    }
    return { role: obj.role, content: obj.content };
  });

  const db = createClient(requireEnv("NEXT_PUBLIC_SUPABASE_URL"), requireEnv("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: client, error: clientErr } = await db.from("clients").select("id, name").eq("id", clientId).maybeSingle();
  if (clientErr) throw clientErr;
  if (!client) throw new Error(`Client ${clientId} not found.`);

  let conversationId: string;
  if (updateConversationId) {
    const { data: existing, error: existingErr } = await db
      .from("conversations")
      .select("id")
      .eq("id", updateConversationId)
      .eq("client_id", clientId)
      .maybeSingle();
    if (existingErr) throw existingErr;
    if (!existing) throw new Error(`Conversation ${updateConversationId} not found for client ${clientId}.`);
    conversationId = existing.id;

    const { error: deleteErr } = await db.from("messages").delete().eq("conversation_id", conversationId);
    if (deleteErr) throw deleteErr;
  } else {
    const { data: convo, error: convoErr } = await db
      .from("conversations")
      .insert({ client_id: clientId })
      .select("id")
      .single();
    if (convoErr) throw convoErr;
    conversationId = convo.id;
  }

  const now = Date.now();
  const rows = messages.map((m, i) => ({
    conversation_id: conversationId,
    client_id: clientId,
    role: m.role,
    content: m.content,
    // Strictly increasing, 10s apart, ending 10s before now — guarantees
    // ordering independent of insert speed, and sorts before whatever the
    // first live (seed-continuing) message adds next.
    created_at: new Date(now - (messages.length - i) * 10_000).toISOString(),
  }));

  const { error: insertErr } = await db.from("messages").insert(rows);
  if (insertErr) throw insertErr;

  const touch = await db.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
  if (touch.error) throw touch.error;

  console.log(
    `${updateConversationId ? "Re-seeded" : "Seeded"} ${messages.length} messages for ${client.name} (${clientId}).`,
  );
  console.log(`\n  ${conversationId}\n`);
  console.log("Pass this as conversationId on the first POST /api/chat call that continues this history.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
