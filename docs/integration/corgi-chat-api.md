# Corgi Chat API — Integration Guide

A hosted chat API. You build the chat UI; the API handles authentication, knowledge retrieval, the language model, and conversation state. One request streams a grounded assistant reply; another returns the opening greeting and quick-reply chips.

---

## 1. Base URL

```
https://exactly-chat.vercel.app
```

## 2. Authentication

Every request needs an API key, sent as a Bearer token:

```
Authorization: Bearer eck_39f147a494077176_f4X20Qy79qVEOLVRXWk-braZURCeTev3
```

This key is **publishable** — it is designed to live in front-end code (like a Stripe publishable key). It identifies the client; it is not a secret. The real access controls are the domain whitelist (below) and per-client usage limits.

## 3. Domain whitelist — read this first

The API only accepts browser requests from **whitelisted origins**. Any request from a non-whitelisted origin returns **403**.

Already whitelisted: `https://corgi-website-alpha.vercel.app`, `http://localhost:3000` (local dev), and `https://exactly-chat.vercel.app` (the hosted demo, §8). **Send us every other origin you'll call from** — staging, a different local dev port, any additional preview deployments — and we'll add them instantly (no redeploy).

> Note: the origin is your site's origin (scheme + host + port), not a path and with no trailing slash. `http://localhost:3000` and `http://localhost:5173` are different origins; `https://corgi-website-alpha.vercel.app` and `https://corgi-website-alpha.vercel.app/` are treated as the same origin by the browser (it always sends the slash-less form).

## 4. Endpoints

### `GET /api/chat/config` — the opening

Call once when the widget loads. Returns the greeting bubble and the quick-reply chips.

Request headers: `Authorization: Bearer <key>`

Response (JSON):

```json
{
  "name": "Corgi",
  "openingBubbles": [
    "Corgi sells business insurance directly, with no broker. Most quotes in minutes. What can I help you figure out?"
  ],
  "chips": ["What coverage do I need?", "Compare my options", "Get insured", "Need coverage quickly", "Something else"],
  "scheduler": { "enabled": false, "provider": null }
}
```

Render each `openingBubbles` entry as an assistant message. Render `chips` as quick-reply buttons; tapping a chip sends its label as the message, with `chipTapped: true` set on that request (see §4's `POST /api/chat`) so the assistant knows it was tapped rather than typed. `scheduler.enabled` is `false` for this client — see §7, booking a demo is handled entirely in chat text, there is no separate scheduler embed to render.

### `POST /api/chat` — send a message, stream the reply

Request headers:

```
Authorization: Bearer <key>
Content-Type: application/json
```

Request body:

```json
{ "message": "Do you do trucking insurance?", "conversationId": "optional" }
```

- **First message of a conversation:** omit `conversationId`.
- The response body is a **stream of plain text** — the assistant's reply, arriving token by token. Read it as a stream and append to the UI as it arrives.
- Read the **`x-conversation-id`** response header and send it back as `conversationId` on every subsequent message to continue the same conversation. Conversation history lives on the server; you only need to remember this id.
- **`chipTapped` (optional boolean):** set `true` only when `message` is the exact label of a chip the visitor tapped, and omit it (or send `false`) for anything they typed themselves — even if it happens to match a chip's wording exactly. This is how the assistant tells a bare chip tap (handled as its own case — a short acknowledgment, not a sales pitch) apart from a visitor actually describing their situation in those same words. Example:

  ```json
  { "message": "Compare my options", "conversationId": "...", "chipTapped": true }
  ```

## 5. Errors

Errors return JSON `{ "error": "..." }` with an HTTP status:

| Status | Meaning |
|--------|---------|
| 400 | Missing or invalid body (e.g. no `message`) |
| 401 | Missing or invalid API key |
| 403 | Origin not whitelisted (see §3) |
| 404 | Unknown `conversationId` |
| 500 | Server error |

## 6. Example (vanilla JS, streaming)

```js
const BASE = "https://exactly-chat.vercel.app";
const API_KEY = "eck_39f147a494077176_f4X20Qy79qVEOLVRXWk-braZURCeTev3";
let conversationId = null;

// 1. Load the opening once
async function loadOpening() {
  const res = await fetch(`${BASE}/api/chat/config`, {
    headers: { Authorization: `Bearer ${API_KEY}` },
  });
  return res.json(); // { name, openingBubbles, chips, scheduler }
}

// 2. Send a message and stream the reply. `onToken` is called with each chunk.
async function sendMessage(message, onToken) {
  const res = await fetch(`${BASE}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({ message, conversationId }),
  });

  if (!res.ok) {
    const { error } = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(`${res.status}: ${error}`);
  }

  // Remember the conversation id for the next turn
  conversationId = res.headers.get("x-conversation-id") ?? conversationId;

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    onToken(decoder.decode(value, { stream: true }));
  }
}

// Usage
// const opening = await loadOpening();
// await sendMessage("What coverage do I need?", (t) => appendToUI(t));
```

## 7. Behaviour notes

- **This is a prospect sales mirror, not a production commercial configuration.** It's built from Corgi's own public website (corgi.insure and trucking.corgi.insure), compiled into a verified fact layer with every claim quote-checked against the capture. There is no illustrative/invented commercial layer here — Corgi already publishes its own planning estimates and limits, and the assistant quotes those, labeled as estimates.
- **Corgi sells a regulated product, so the assistant holds hard lines regardless of how it's asked:** it will never say a specific claim or incident is covered, never state or imply a premium beyond what's published, never confirm coverage is available in a visitor's state beyond the published property list ("not all products are available in all states" for everything else), and never claim to have submitted a real application, bound a policy, or issued a certificate. Every next step (starting an application, a property coverage review, trucking, a demo booking) is simulated in this mirror — nothing real is created.
- **It answers "who's the insurer" by product line, not with one blanket statement** — this is the one factual point Corgi asked us to get exactly right: startup lines (General Liability, D&O, Tech E&O, Cyber, etc.) are underwritten primarily by Technology Risk Retention Group (TRRG); property, property-owners' GL, the Community Association Package, and liquor liability are issued by Corgi Insurance Company on a non-admitted, surplus-lines basis; trucking is a separate program under a separate insurer (CarrierGuard Transportation Risk Retention Group). State guaranty funds don't cover risk-retention-group or surplus-lines policies, and the assistant says so plainly when asked what protects the visitor if the insurer fails.
- **Gaps in what's published are explained, not hidden, and only once.** When the published material doesn't settle a question (no premium for property/trucking, no www phone number or hours, no state list for startup lines), the assistant says so plainly. The first time a gap actually matters to the conversation, it also explains — once per conversation, in Corgi's own voice — that this version works from publicly available information and a production version would have those details confirmed by Corgi's team. It never repeats that explanation or turns it into a pitch.
- **No separate scheduler UI to build.** Like Reunited, this one doesn't open a Calendly-style embed (`scheduler.enabled` is `false`, §4). Self-serve routing to the right process (startup application, property review, trucking) is the default next step; booking a demo with a specialist only happens when the visitor asks for a person, and happens entirely as chat text — offered times, name/email/company name, a plain-language confirmation. The widget's first screen should show this disclosure once, up front (the assistant will quote it back verbatim only if a visitor directly asks what it's built from):

  > Built from the company's public website and selected public sources. Where those sources don't answer, clearly marked illustrative industry guidance may be used and is not the company's policy or terms. Times and confirmations here are examples of the production experience; no appointment is created. Production is built from information and operating knowledge the client supplies or approves.

- **Never routes to a phone call**, including the one published trucking claims number — that's a fact the assistant can state (claims and 24/7 roadside only), never a next step it offers.
- **Not for individuals.** Corgi sells business insurance, not personal lines; a visitor asking about renters or personal coverage gets a brief, kind redirect, not a string of discovery questions.
- Replies are direct and precise rather than salesy — insurance is a regulated product, and getting the distinctions right matters more than enthusiasm.
- **Conversation state is server-side.** The only thing you persist client-side is `conversationId` (e.g. in `localStorage`) if you want a visitor to resume after a refresh.

## 8. Live reference implementation

A working reference UI is deployed at:

```
https://exactly-chat.vercel.app/demo
```

Paste the API key to see the exact expected behaviour (opening bubble, chips, streaming, grounded answers, the gaps-rule explanation, graceful declines) and compare against your own integration. This origin is already whitelisted for the Corgi key, so the hosted demo works without any extra setup.

Note: this reference UI does not send `chipTapped` on its own chip buttons — it's a minimal harness for exercising the API, not a production widget. Your own integration should send it as described in §4.
