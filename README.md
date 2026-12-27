# Dellivery NDR Rescue

Around 18% of cash-on-delivery parcels fail on the first try. Often the customer just missed a call or the pincode was wrong, but the parcel goes back anyway and the brand pays ₹150 to ₹200.

This app messages the customer as soon as a delivery fails, in English, Hinglish, Hindi or Tamil. It sorts out a new time, a corrected address or online payment, and saves the result in the TMS. The ops team can watch every chat and step in whenever they want.

Start with the [discovery note](docs/discovery.md) for the thinking behind it.

## Run it

```bash
npm install
cp .env.example .env.local
npm run dev
```

`.env.example` explains each setting. You only need `TMS_API_KEY` to get going. Then open http://localhost:3000.

## Put it on Vercel

1. Import this repo.
2. Under Storage, add **Upstash for Redis** and connect it. Don't skip this: without it, chats can vanish between messages.
3. Add the settings from `.env.example`.
4. Redeploy and open `/api/health`. It should say `"storage":"redis"`.
5. Fill it with demo chats: `npm run seed -- https://your-app.vercel.app`

Anyone with the link can use the console unless you set `OPS_PASSWORD`.

## How it works

1. We poll the TMS for failed deliveries. There's a webhook too, but it drops events, so we don't depend on it.
2. The agent opens with a question that fits the reason: "when should we come?" or "what's the right address?"
3. It reads the reply with local rules. If they can't make sense of it, an LLM gets a masked copy and picks a label.
4. It repeats the plan back. Nothing is saved until the customer says yes.
5. It writes to the TMS and tells the customer what was booked.

| Where | What's there |
|---|---|
| `lib/nlu.ts`, `lib/lexicon.ts` | Understanding what the customer means |
| `lib/agent.ts` | The conversation |
| `lib/copy.ts` | Everything the agent can say, in four languages |
| `lib/tms.ts` | Talking to the TMS |
| `lib/llm.ts` | The LLM backup |
| `lib/service.ts` | Queue, metrics, reminders |

### Never booking twice

The TMS sometimes saves a booking and then loses the reply. If you just retry, the courier gets the parcel twice. So we save an idempotency key before the first try and use it for every retry. If we still don't get an answer, we look the shipment up. If that fails too, we tell the customer it isn't confirmed yet and flag it to the desk.

### Keeping it safe

- STOP works at any point and is permanent.
- The agent only sends text from `lib/copy.ts`, so it can't make up a discount. If someone on the desk types one, the message is blocked.
- Addresses never go to the LLM. Names, phone numbers and pincodes are masked before anything is sent or logged.

## Test endpoints

Set `EVAL_HOOKS_ENABLED=true` to turn these on.

- `POST /api/eval/conversations` with `{"awb","tms_api_key"}` returns `{"conversation_id","messages":[{"text"}]}`
- `POST /api/eval/conversations/{id}/messages` with `{"text"}` returns `{"messages":[{"text"}]}`

After a STOP, `messages` comes back empty.

## Tests

| Command | What it does | Result |
|---|---|---|
| `npm test` | Conversations, TMS failures, masking, and about 80 phrases tried at seven points in a chat | All pass |
| `npm run eval` | The 300 sample conversations, on a fake TMS that fails a lot | 300 of 300, ₹0.61 in messages per rescue |
| `npm run eval:live -- <url>` | 24 new conversations on the real sandbox | 24 of 24 |

I wrote the rules with those 300 samples in front of me, so 300 of 300 doesn't mean it's perfect. When I first tried fresh slang, it missed a lot. It didn't book anything wrong, it just asked again. I added those phrases, and the LLM is there for the next ones.

## Extras

- **Voice call.** Click "Voice call" in the console and the customer's chat page rings. The agent talks and listens in their language. It runs in the browser, so it isn't a real phone call. Use Chrome.
- **Pincode check** before we confirm an address.
- **Replies in Hindi and Tamil script.**
- **Settings per brand** for tone, languages and what the agent may do.

## What it doesn't do yet

- Customers chat on a web page, not on WhatsApp itself.
- Polling, reminders and retries run while someone has the console open, plus once a day on Vercel's free plan. In production, call `/api/cron` every few minutes.
- To use the webhook, register `https://your-app.vercel.app/api/webhooks/ndr` with the TMS (`POST /v1/webhooks`).
