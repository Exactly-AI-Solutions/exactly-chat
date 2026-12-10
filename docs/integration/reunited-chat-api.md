# Reunited Clothing Chat API — Integration Guide

A hosted chat API.
You build the chat UI; the API handles authentication, the knowledge base, the language model, and conversation state.
One request streams a grounded assistant reply; another returns the opening greeting and quick-reply chips.

---

## 1. Base URL

```
https://exactly-chat.vercel.app
```

## 2. Authentication

Every request needs an API key, sent as a Bearer token:

```
Authorization: Bearer eck_a3fe7fdfa62db95a_nXBXkmJYd2k6MP3H_JCd4Z5UxZZ17-c3
```

It is **publishable**: it is designed to live in front-end code, like a Stripe publishable key, and it identifies the client rather than acting as a secret.
The real access controls are the domain whitelist (below) and per-client usage limits.
If a key is ever pasted somewhere public, tell us and we will revoke it and issue a new one.

## 3. Domain whitelist: read this first

The API only accepts browser requests from **whitelisted origins**.
Any request from another origin returns **403**.

Currently whitelisted for this client:

- `https://reunited-clothing.vercel.app`
- `https://exactly-chat.vercel.app` (the hosted reference UI, section 8)
- `http://localhost:3000` (local development)

**Send us every other origin you'll call from** (staging, a different local port, extra preview deployments) and we'll add it instantly, with no redeploy.

> The origin is your site's scheme, host and port, with no path and no trailing slash.
> `http://localhost:3000` and `http://localhost:5173` are different origins.
> Vercel preview deployments each get a different hostname, so each one needs adding unless we agree a wildcard pattern.

## 4. Endpoints

### `GET /api/chat/config`: the opening

Call once when the widget loads.
Returns the greeting bubbles and the quick-reply chips.

Request headers: `Authorization: Bearer <key>`

Response (JSON):

```json
{
  "name": "Reunited Clothing",
  "openingBubbles": [
    "Reunited Clothing is a New York–based fashion platform that builds brands, creates products, and connects ideas to market.",
    "Where do you want to start?"
  ],
  "chips": ["Private Label", "Develop My Brand's Line", "A Collaboration", "Something Else"],
  "scheduler": { "enabled": false, "provider": null }
}
```

Render each `openingBubbles` entry as an assistant message.
Render `chips` as quick-reply buttons.
Tapping a chip sends its label as the message, with `chipTapped: true` on that request, so the assistant knows it was tapped rather than typed (see below).
`scheduler.enabled` is `false`: there is no calendar embed to build.
Booking a conversation is handled entirely as chat text (section 7).

### `POST /api/chat`: send a message, stream the reply

Request headers:

```
Authorization: Bearer <key>
Content-Type: application/json
```

Request body:

```json
{ "message": "Do you work with creators?", "conversationId": "optional" }
```

- **First message of a conversation:** omit `conversationId`.
- The response body is a **stream of plain text**: the assistant's reply, arriving as it is generated. Read it as a stream and append to the UI as it arrives.
- Read the **`x-conversation-id`** response header and send it back as `conversationId` on every later message in the same conversation. Conversation history lives on the server; you only need to remember this id.
- **`chipTapped` (optional boolean):** set `true` only when `message` is the exact label of a chip the visitor tapped. Omit it (or send `false`) for anything they typed, even if it happens to match a chip's wording. This is how the assistant tells a bare chip tap, which it handles as its own case with a short, low-pressure reply, from a visitor describing their situation in the same words. Example:

  ```json
  { "message": "Private Label", "conversationId": "...", "chipTapped": true }
  ```

- **`opener` (optional string id):** set it on the visitor's message when they are replying to a fixed message the widget showed without calling the API (a page opener, a limit message, the Contact opener). The server saves that message's configured text as a bot turn just before the visitor's message, so the assistant knows what "yes" is answering. Send only the id, never the text. The ids and texts live in the client's `widget_config.openers`; the text must match what the widget displays.
  Send it once, with the first visitor message after the fixed message appears. It works on a new conversation (omit `conversationId`) or an existing one. An id the server doesn't know is ignored (the reply still works) and the response carries `x-opener-ignored: true`. An id that isn't lowercase letters, digits, `-` or `_` (max 64) returns 400. Example:

  ```json
  { "message": "yes", "conversationId": "...", "opener": "contact" }
  ```

- **`page` (optional object):** `{ "path": "/private-label", "label": "Private Label" }` on any normal message request tells the model which page the visitor is on, so it can answer "what page am I on" and use the page when relevant.
  `path` is required when `page` is present, `label` is optional; strings are trimmed, stripped of control characters and capped at 120 characters.
  A wrongly typed `page` returns 400.
  It is per-turn only: never stored in history and added as a short note outside the cached system prompt.
  Ignored on `pageChange` turns.

- **`pageChange` (optional object):** asks for a one-time acknowledgment when the visitor navigates the host site after engaging with the chat. Send it **instead of** `message` (combining it with `message`, `chipTapped` or `opener` returns 400). Example:

  ```json
  { "conversationId": "...", "pageChange": { "from": "/", "to": "/private-label", "label": "Private Label", "first": true } }
  ```

  `to` is required; `from`, `label` (a human page name) and `first` (boolean, informational, default `true`) are optional. Strings are trimmed, stripped of control characters and capped at 120 characters.
  The reply has the same shape as any other reply: a plain-text body (the model's short acknowledgment, tied to what was being discussed) plus `x-conversation-id`, with one extra header, `x-turn-type: page-change`.
  There is no visitor message: nothing is saved as a visitor turn, only the acknowledgment is saved (as an assistant turn), and the turn is traced as `page-change` rather than `chat`.
  The server enforces no message cap, so this turn counts toward one only if the caller counts it.
  Call it for the widget's `first: true` page change.
  For later page changes send `first: false`: this is log-only. The server makes no model call, stores no turn, records a Langfuse event named `navigation` (tag `type:navigation`, with `from`, `to`, `label` and the conversation as the session) and returns **204 with no body** plus `x-conversation-id` and `x-turn-type: navigation`. `conversationId` is required (400 if missing, 404 if unknown).

- **`thinkingEffort` (optional):** `"high"` (default) or `"xhigh"`. You normally never need to send this.

Useful response headers (all optional to read): `x-conversation-id`, `x-thinking-effort`, `x-demo-offer-count`, `x-demo-offer-limit-active`.

## 5. Errors

Errors return JSON `{ "error": "..." }` with an HTTP status:

| Status | Meaning |
|--------|---------|
| 400 | Missing or invalid body (for example no `message`) |
| 401 | Missing or invalid API key |
| 403 | Origin not whitelisted (section 3) |
| 404 | Unknown `conversationId` |
| 500 | Server error |

## 6. Example (vanilla JS, streaming)

```js
const BASE = "https://exactly-chat.vercel.app";
const API_KEY = "eck_a3fe7fdfa62db95a_nXBXkmJYd2k6MP3H_JCd4Z5UxZZ17-c3";
let conversationId = null;

// 1. Load the opening once
async function loadOpening() {
  const res = await fetch(`${BASE}/api/chat/config`, {
    headers: { Authorization: `Bearer ${API_KEY}` },
  });
  return res.json(); // { name, openingBubbles, chips, scheduler }
}

// 2. Send a message and stream the reply. `onToken` is called with each chunk.
async function sendMessage(message, onToken, { chipTapped = false } = {}) {
  const res = await fetch(`${BASE}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({ message, conversationId, ...(chipTapped ? { chipTapped: true } : {}) }),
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
// await sendMessage("Private Label", (t) => appendToUI(t), { chipTapped: true });
// await sendMessage("We want a private-label knitwear program", (t) => appendToUI(t));
```

Replies are Markdown (bold, bullet lists) and may contain a small footnote line such as `<sub>*Illustrative, not from Reunited's KB*</sub>`.
Render Markdown, including the `<sub>` tag, or strip the tag consistently.
The label is a required disclosure on planning figures, so please do not drop it silently.

## 7. Behaviour notes

- **Speaks as Reunited.** The assistant is a member of the Reunited team: it says "we" and "our", never narrates the company in the third person, and doesn't cite "our site" to introduce a fact.
- **Built from Reunited's public site only.** The knowledge base is a verified fact layer built from eleven pages of reunitedclothing.com (captured 2026-11-16). Where the site doesn't say, the assistant says it can't confirm it. It never invents retailers, certifications, people, prices or commitments.
- **Illustrative planning figures.** Reunited's site publishes no prices, minimums or lead times. For those questions the assistant uses a fixed set of clearly labelled planning figures and never presents them as Reunited's actual terms. Every turn that states such a figure ends the figure's sentence with the label above.
- **Retailers and collaborations** are named only as the Retail Partners page lists them, with the label the page gives each. The assistant does not say what any relationship covered.
- **Contact.** For Reunited itself it gives `contact@reunitedclothing.com` and the Contact page form. It has no phone number or street address and never routes a visitor to a phone call.
- **Questions about the assistant and about Exactly.** The assistant answers who built it, how it works, what it costs, how to get one for another company, and who to contact at Exactly (Mitch Kaplan, `mitch@exactlychat.com`, and Deb Wong Kaplan, `deb@exactlychat.com`), then returns to Reunited. It does not pitch Exactly unprompted.
- **Booking is chat text, with no calendar UI.** When a visitor wants to talk to the team, the assistant offers three example times, asks for name and email, and confirms in plain language. No appointment is created. The widget's first screen should show this disclosure once, up front (the assistant quotes it back only if a visitor asks about the disclaimer itself):

  > Built from the company's public website and selected public sources. Where those sources don't answer, clearly marked illustrative industry guidance may be used and is not the company's policy or terms. Times and confirmations here are examples of the production experience; no appointment is created. Production is built from information and operating knowledge the client supplies or approves.

- **Pacing.** Answers are meant to be short when the question is short. The assistant asks a question only when it helps, at most one per reply. After a visitor says "thanks" or "just looking", it stops.
- **At most one unsolicited next-step offer** per conversation. A visitor who asks for a person or a meeting gets one at once.
- **Conversation state is server-side.** The only thing you persist client-side is `conversationId` (for example in `localStorage`) if you want a visitor to resume after a refresh.

## 8. Live reference implementation

A working reference UI is deployed at:

```
https://exactly-chat.vercel.app/demo
```

Paste the API key to see the expected behaviour (opening bubbles, chips, streaming, grounded answers, labelled figures, graceful declines) and compare it with your own integration.
This origin is already whitelisted for this client, so the hosted demo works with no extra setup.
The reference UI does not send `chipTapped` from its chip buttons; it is a minimal harness for exercising the API, not a production widget.
Your integration should send it as described in section 4.
