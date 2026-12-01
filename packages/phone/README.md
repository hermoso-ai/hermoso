# @hermoso/phone

Bring-your-own-phone: calls, SMS, MMS and RCS through **your own** Twilio or Telnyx account. The carrier is your
carrier: you own the numbers, the 10DLC brand and campaign, and the bill. Optional AI voice agents run on your own
Vapi, Retell AI, ElevenLabs or Telnyx account.

- **Numbers**: search (hidden-digit rows on restricted accounts are counted, not offered), buy, configure, release
  (buy and release are dry runs until `confirm: true`).
- **Messaging**: SMS/MMS (up to 10 attachments, 1,600 characters, GSM-7 / UCS-2 segment counts), scheduled sends via a
  Twilio Messaging Service or Telnyx `send_at`, RCS through a Twilio Messaging Service (RCS first, SMS fallback), the
  Twilio WhatsApp Sandbox.
- **Compliance switches**, all **off** by default: quiet hours in the recipient's local time (worked out from the
  number), an opt-out list fed by STOP / START keywords, a consent check that notes (never blocks). The carrier's own STOP
  handling is left untouched.
- **Calls**: forwarding to a phone, a SIP address, a browser softphone or (Twilio) a `wss://` media stream; recording;
  missed-call text-back; click-to-call bridges; call tracking per campaign; live-call hang-up and blind transfer.
- **Webhooks**: Twilio `X-Twilio-Signature` (HMAC-SHA1) and Telnyx Ed25519 verification; deliveries that cannot be
  verified are read back from the carrier before anything acts on them.
- **A2P 10DLC**: build Twilio's two Trust Hub bundles from the business details, file brands and campaigns (every id is
  read back first), toll-free verification, OTP / appeal / re-vet follow-ups.
- **SIP**: Twilio Elastic SIP Trunking and Telnyx credential / FQDN / IP connections; Twilio Access Tokens and Telnyx
  telephony credentials for a browser softphone.
- **Voice agents**: one agent spec for Vapi, Retell AI, ElevenLabs and Telnyx AI assistants; numbers, single and batch
  calls, call read-back (transcript, summary, outcome, recording), webhook signature checks.

## Hooks it calls (from `@hermoso/core`)

| Hook | When |
| --- | --- |
| `hooks.abuse.check({ event, account, ip, meta })` | before every send (`phone.sms.send`), call (`phone.call.place`, `voice.call.place`, `voice.batch.place`) and number purchase (`phone.number.buy`). `{ allow: false }` stops it with a 403 `PhoneError`. |
| `hooks.audit.record(event)` | after each sent message, placed call, number bought / configured / released, opt-out or consent change, compliance change, 10DLC filing and voice-agent change. |

No billing hook is called: the carrier and the voice platform bill you directly. Hooks are read at call time, so a host
can install its own with `setHooks`.

## Adapters

- **HTTP**: every network call goes through an injectable `fetch` (`createPhoneClient({ fetch })`, default
  `globalThis.fetch`). Lower-level modules take an axios-shaped `c.http`; `httpFromFetch(fetch)` builds one.
- **Store**: consent / opt-outs, the message and call logs, per-number settings and a few learned ids live behind the
  `PhoneStore` interface (`src/store.js`). `memoryPhoneStore()` is the in-memory default; back it with your database.

## Usage

```js
import { createPhoneClient } from '@hermoso/phone';

const phone = createPhoneClient({
  provider: 'twilio',
  accountSid: process.env.TWILIO_ACCOUNT_SID,
  authToken: process.env.TWILIO_AUTH_TOKEN,        // also verifies X-Twilio-Signature
  webhookBaseUrl: 'https://example.com/phone/hooks', // <base>/sms, /status, /voice, /dial, /recording, /softphone
  account: 'acct_123',                             // passed to the hooks
});

await phone.setCompliance({ optOutList: true, quietHours: true });
const r = await phone.sendSms({ to: ['+14155550124'], text: 'Your order shipped.' });

await phone.configureNumber({ number: '+14155550123', forwardTo: '+14155550199', record: true,
  missedCallText: 'Sorry we missed you. We will call back shortly.' });

// In your HTTP server (raw body required for signature checks):
app.post('/phone/hooks/:kind', express.raw({ type: '*/*' }), async (req, res) => {
  const out = await phone.handleWebhook({ kind: req.params.kind, url: `https://example.com${req.originalUrl}`,
    method: req.method, headers: req.headers, rawBody: req.body, query: req.query });
  res.status(out.status).type(out.contentType).send(out.body);
});
```

Telnyx: `createPhoneClient({ provider: 'telnyx', apiKey, publicKey, webhookBaseUrl })`. The TeXML account id that call
history needs is learned from the first voice webhook (or pass `texmlAccountSid`).

Voice agents:

```js
import { createVoiceAgentClient } from '@hermoso/phone';
const vapi = createVoiceAgentClient({ provider: 'vapi', apiKey: process.env.VAPI_KEY });
const agent = await vapi.createAgent({ name: 'Front desk', prompt: 'You answer calls for Example Shop…' });
```

The pure rules (`normE164`, `classifyKeyword`, `sendVerdict`, `smsSegments`, `inboundCallTwiml`, signature checks …)
are exported too, and need no network.

## Agent and MCP tools

`getTools(options)` returns the phone tools in the shared open tool shape (loaded by `@hermoso/agent` and `@hermoso/mcp`):
`phone_list_numbers`, `phone_search_numbers`, `phone_buy_number`, `phone_configure_number`, `phone_release_number`,
`phone_lookup_number`, `send_sms`, `phone_list_messages`, `place_phone_call`, `phone_list_calls`,
`phone_call_tracking_report`, `phone_get_compliance`, `phone_set_compliance`, `phone_check_quiet_hours`,
`phone_list_consent`, `phone_set_opt_out`, `phone_record_consent`, `phone_registration_status`, `voice_list_agents`,
`voice_create_agent`, `voice_place_call`, `voice_batch_calls`, `voice_list_calls`, `voice_get_call`.

Texts and calls are gated as outward, buying a number and number lookups as spend, releasing a number as delete.
Connections are built on first use from `options.phone` / `options.voice` (or `options.client` / `options.voiceClient`),
else from `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` (or `TWILIO_API_KEY_SID` + `TWILIO_API_KEY_SECRET`), `TELNYX_API_KEY`,
`PHONE_WEBHOOK_BASE_URL`, and `VAPI_API_KEY` / `RETELL_API_KEY` / `ELEVENLABS_API_KEY` (`VOICE_AGENT_PROVIDER` picks one).

## Tests

`npm test` (mocked HTTP only; signatures are computed for real in the tests).

Apache-2.0
