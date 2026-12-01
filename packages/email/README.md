# @hermoso/email

Email sequences, one-to-one outreach and the deliverability safety rails, over **your own** sending account.

- **Sequences**: multi-step email (and optional SMS / WhatsApp / DM) sequences with sending windows (per lead time zone),
  merge fields that refuse to send half-filled, A/B variants, review-before-send, one-contact-per-company rules,
  reply branching, and a claim-before-send state machine that never sends the same step twice.
- **Deliverability safety**
  - **Drip brake**: account / mailbox daily caps, hourly caps, per-recipient-domain pacing (gap, hourly, daily),
    warm-up ramps, the automatic pause (auth, blocked, complaint, bounce rate, failure rate) and broadcast batch health.
  - **Suppression list**: unsubscribes, hard bounces, complaints, provider suppressions, `@domain` entries.
  - **Bounce classification**: SMTP codes, RFC 3463 enhanced status, DSNs and every provider's webhook. **A full mailbox
    (`452 4.2.2`, `552 5.2.2`, "over quota", "out of storage") is a SOFT bounce**, whatever the code class or the provider
    label says: it is retried later and never suppressed (an opt-in threshold can escalate a mailbox that stays full).
  - **One-click unsubscribe**: RFC 8058 `List-Unsubscribe` + `List-Unsubscribe-Post`, an HMAC-signed token, a sender
    footer with postal address, and a refusal of any commercial email that lacks them.
  - **Send-once idempotency**: claim before send, release only on a provable non-send, never re-send an unknown outcome.
  - **Reply detection / threading**: IMAP (DSN, ARF complaint, auto-reply, reply-to-our-Message-ID) and Microsoft Graph
    classification; `In-Reply-To` / `References` threading; rule-based reply labels and out-of-office return dates.
- **Verification**: syntax, MX / null MX / implicit MX, role addresses, typo suggestions, duplicates, an injectable deep check.

## Provider adapters (`@hermoso/email/providers`)

| name | config |
| --- | --- |
| `smtp` | `{ transport }`: any `sendMail({ envelope, raw })` (a nodemailer transport works as is) |
| `sendgrid` | `{ apiKey }` |
| `resend` | `{ apiKey }` (the send-once key is also sent as `Idempotency-Key`) |
| `postmark` | `{ serverToken, stream }` |
| `mailgun` | `{ apiKey, domain, region: 'us' \| 'eu' }` |
| `ses` | `{ region, credentials }` or `{ region, signer }` (SES v2, SigV4, raw MIME) |
| `gmail` | `{ accessToken \| getAccessToken }` (OAuth `gmail.send`) |
| `outlook` | `{ accessToken \| getAccessToken }` (Microsoft Graph) |

Every adapter takes an injectable `fetch` (or transport) and throws one error shape, `EmailProviderError`
`{ kind, notSent, unknownOutcome, retryable, recipients }`. Webhooks: `normalizeEvents(provider, payload)` plus
`verifySvix`, `verifySendgrid`, `verifyMailgun`, `verifySnsMessage`, `verifyBasicAuth`.

## Hooks it calls (from `@hermoso/core`, no-ops in the open build)

- `hooks.abuse.check({ event: 'email.send' | 'email.outreach.send' | 'email.outreach.message', account, ip, meta })`
  before every outbound send; `{ allow: false }` refuses it.
- `hooks.audit.record(event)` for sends, failures, pauses, lead state changes and replies.
- `hooks.billing.reserve / settle / release` only around the optional deep verification check.

State lives in an injectable store (`get / set / update / delete`); `createMemoryStore()` is the default.

## Usage

```js
import { createSender, createSuppressionList, createDripBrake, createProvider } from '@hermoso/email';

const provider = createProvider('resend', { apiKey: process.env.RESEND_API_KEY });
const suppression = createSuppressionList();
const brake = createDripBrake({ limits: { mailboxDaily: 200, perDomainGapMs: 30_000 } });
const sender = createSender({
  provider, suppression, brake,
  identity: { senderName: 'Ann Lee', company: 'Example Co', postalAddress: '1 Main St, Springfield 12345' },
  unsubscribe: { baseUrl: 'https://example.com/unsubscribe', secret: process.env.UNSUB_SECRET },
});
await sender.send({ from: 'ann@example.com', to: 'bob@example.org', subject: 'Hello', text: 'Hi Bob' },
  { purpose: 'marketing', idempotencyKey: 'welcome-bob' });
```

Outreach: `createOutreach({ store, mailboxes, suppression, brake, identity, unsubscribe })` →
`addLeads(rows, { listConfirmed: true })`, `saveSequence`, `enroll`, `run()` on a schedule, and
`recordInbound(rows)` with what `classifyImapMessage` / `classifyGraphMessage` found.

## Agent and MCP tools

`getTools(options)` returns 19 tools in the shared open tool shape (group `email`): `send_email`, `email_list_sequences`,
`email_save_sequence`, `email_pause_sequence`, `email_resume_sequence`, `email_add_leads`, `enroll_email_leads`,
`send_due_sequence_emails`, `email_stop_lead`, `email_set_sender_identity`, `email_list_suppressions`,
`email_add_suppression`, `remove_email_suppression`, `verify_email_addresses`, `classify_email_bounce`,
`email_record_events`, `email_sending_status`, `email_pause_mailbox`, `email_resume_mailbox`. Sending, enrolling and
resuming are outward (they need the user's yes) and removing a suppression is a delete. Options: `{ store, provider |
credentialStore + providerName + account, from, mailboxes, identity, unsubscribe, limits }` (see `src/tools.js`);
`getTools()` with nothing works, and a sending tool says what to connect.

## Tests

`npm test` (mocked HTTP only).

Apache-2.0
