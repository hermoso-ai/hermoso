# @hermoso/crm

Contacts, deals and a pipeline, lead statuses, lead signals and scoring, and sync with HubSpot, Salesforce,
Mailchimp, Klaviyo and HighLevel. Every adapter runs on **your own** credentials (a private-app token, an OAuth grant from
your own app, an API key you paste) and takes an injectable `fetch`; every stateful piece takes an injectable store.

Plain ESM JavaScript, Node 22.5+, Apache-2.0. No build step.

```sh
npm install @hermoso/crm
```

From source: `git clone https://github.com/hermoso-ai/hermoso.git && cd hermoso && npm install`, then import `@hermoso/crm` from inside the checkout (npm workspaces link it),
or `npm install /path/to/hermoso/packages/crm` from your own project.

```js
import { createContactBook, createDealBoard, createHubSpotClient, hubspotDestination, syncLeads } from '@hermoso/crm';
// or only this half:  import { … } from '@hermoso/crm/crm';
```

## Contacts

One contact list per workspace, across channels (email, SMS, WhatsApp, Instagram, Messenger, iMessage, Telegram, LINE, X,
Bluesky, Slack and more).

- **Dedupe and merge.** A row is matched to every existing contact it shares an identity with (email, E.164 phone, a
  platform id or `platform@handle`). When one row bridges two contacts they are the same person and are merged into the
  oldest. `merge(refs)` merges on request; `duplicates()` lists contacts that share an identity and *possible* duplicates
  (same name at the same company), which are never merged automatically.
- **Typed custom fields.** `defineField({ name, type: text|number|date|boolean|select, options })`. A value for a defined
  field is checked and stored in one canonical spelling ("1,200" → `1200`, "Yes" → `true`, "gold" → `Gold`); a value it can
  never hold refuses the row in words. Undefined keys stay free text.
- **Consent is the person's own record.** Opt-in / opt-out per channel; an inbound exact STOP / START keyword is recorded
  against that channel. `reachable()` and `messageTarget()` say whether, and where, a message on a channel can go, and why
  not (e.g. Instagram reaches only people who wrote to the account first).

```js
const book = createContactBook({ store, workspace: 'acme' });
await book.defineField({ name: 'Plan', type: 'select', options: ['Gold', 'Silver'] });
await book.upsert([{ email: 'ann@example.com', phone: '+14155550123', plan: 'gold', tags: 'vip' }]);
await book.list({ tag: 'vip', customFields: { plan: 'Gold' } });
```

## Deals and pipeline

`createDealBoard({ store })`: stages with win probabilities (closed-won / closed-lost), deals tied to contact ids, moves
that keep a stage history, and totals per stage (count, value and probability-weighted value, **per currency**, never
converted), plus open / won / lost totals and the win rate. Replacing the stages never orphans a deal silently.

## Leads

- **Statuses** (`createLeadBoard`): new → contacted → qualified → converted / lost, with an optional value, joined onto
  whatever lead rows you read from your platforms, counted per status.
- **Signals** (`findLeads`): a handful of lookups (companies hiring for a role, starting ads, raising money, people asking
  on Reddit, and more) run through a `source(lookup)` **you** supply, merged into one row per company, inside a hard unit budget.
  A plain description can be turned into lookups by a planner you inject (`PLAN_SYS` / `PLAN_SCHEMA`).
- **Contact step** (`readCompanyContacts`): only business addresses a company publishes on its own pages (mailto links
  and role addresses), where each was found, and a "no solicitation" note when a page carries one. Nothing is guessed.
- **Scoring** (`buildFitContext` + `scoreFit` / `judgeRows`): rule-based fit against audience, industry, size, country and
  the tags a homepage loads. A filter drops a row only on evidence against it; missing evidence is reported as unverified.

## CRM and email-platform adapters

| Adapter | Auth | What |
|---|---|---|
| HubSpot | private-app token, or OAuth with refresh (`onTokens` persists the renewal) | contacts list / search / upsert by email (409 → update), companies, owners, deals create / read / update / search / report, activities |
| Salesforce | OAuth access + refresh token, sandbox or production, instance-URL following | SOQL with `nextRecordsUrl` paging, list / search / get / create / update / delete (dry run first), upsert a person by email, upsert by external id, describe, owners, Task activity |
| Mailchimp | API key (data center from its suffix) | audiences, segments, members paged, upsert by MD5 subscriber hash (transactional unless consent was collected), tags, events, archive |
| Klaviyo | private key, pinned revision | lists, segments, profiles (cursor paging, find, upsert), list membership in batches of 1,000, events |
| HighLevel | sub-account OAuth with rotating refresh tokens (persisted before use) | contacts search / exact lookup / create / update / upsert, opportunities, pipelines, users, notes and tasks |

Every adapter maps the vendor's errors to an HTTP-style `status` with the vendor's own words (`reconnect: true` when the
credential is dead, `retryAfter` on a rate limit), scrubs tokens and keys out of messages, and reads writes back.

`syncLeads(leads, { destination })` pushes lead-form leads (Meta, LinkedIn, TikTok, X, Snapchat, ChatGPT Ads, a site form)
into any destination (`hubspotDestination`, `salesforceDestination`, `mailchimpDestination`, `klaviyoDestination`,
`highlevelDestination`, `contactBookDestination`) **once each**, remembering synced ids in the store. A dry run writes
nothing. `verifyStandardWebhook` checks a signed lead delivery.

## Hooks

The package imports `hooks` from `@hermoso/core` and reads them at call time:

- `hooks.audit.record(event)`: every write and sync (`crm.contacts.upsert`, `crm.hubspot.contact.created`, `crm.leads.sync` and so on).
- `hooks.abuse.check({ event: 'crm.bulk_push', … })`: before a bulk outbound push; `{ allow: false }` refuses it.
- `hooks.billing.reserve / settle / release`: around a lead-signals search only. All are no-ops in the open build.

## Storage

Any object with `async get(key)` and `async set(key, value)`; `memoryStore()` is the default. Each workspace's data is one
JSON value per key, and writes through one board or book are serialized per key.

## Conversions hub

This package also contains the conversions hub (sending conversion events to ad platforms and analytics tools). See
[`src/conversions`](src/conversions) and `import … from '@hermoso/crm/conversions'`.

## Agent and MCP tools

`getTools(options)` returns the package's agent tools (group `crm`): `crm_list_contacts`, `crm_get_contact`, `crm_create_contacts`, `crm_update_contact`, `delete_crm_contacts`, `crm_find_duplicate_contacts`, `crm_merge_contacts`, `crm_set_contact_consent`, `crm_list_contact_fields`, `crm_define_contact_field`, `crm_list_deals`, `crm_pipeline_summary`, `crm_create_deal`, `crm_update_deal`, `delete_crm_deal`, `crm_set_pipeline_stages`, `crm_set_lead_status`, `crm_list_leads`, `crm_find_leads`, `crm_score_leads`, `crm_find_company_contacts`, `crm_list_connected_contacts`, `send_leads_to_crm`, `crm_hubspot_deals_report`, `send_conversions`, `conversions_list_destinations`, `conversions_add_destination`, `delete_conversions_destination`, `conversions_report`.

Options: `store` / `workspace` for the local book and boards; `hubspot`, `salesforce`, `mailchimp`, `klaviyo`, `highlevel` (a client or its constructor options; `HUBSPOT_ACCESS_TOKEN`, `MAILCHIMP_API_KEY` and `KLAVIYO_API_KEY` are read from the environment when not given); `leadSource` / `leadPlanner` for lead signals; `fetchPage`; `conversions` (a hub or its options, including the `credentials` resolver); `fetch`. Pushing leads into a CRM and sending conversions are gated as outward unless they are dry runs; deletes and merges are gated as deletes.

## Tests

```sh
npm test
```

All HTTP is mocked with a fake `fetch` that asserts URL, method, headers and body.

Apache-2.0
