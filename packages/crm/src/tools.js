
import { memoryStore } from './crm/store.js';
import { createContactBook, CONTACT_PLATFORMS } from './crm/contacts.js';
import { FIELD_TYPES } from './crm/fields.js';
import { createDealBoard } from './crm/pipeline.js';
import { createLeadBoard, LEAD_STATUSES } from './crm/lead-status.js';
import { findLeads, readCompanyContacts, contactTargets, leadLine, SIGNAL_TYPE_NAMES, HANDOFF_RULE } from './crm/signals.js';
import { buildFitContext, judgeRows } from './crm/scoring.js';
import { syncLeads, hubspotDestination, salesforceDestination, mailchimpDestination, klaviyoDestination, highlevelDestination, contactBookDestination, LEAD_PLATFORM_IDS } from './crm/lead-sync.js';
import { createHubSpotClient, hubspotListContacts, hubspotDealsReport } from './crm/adapters/hubspot.js';
import { createSalesforceClient, sfList } from './crm/adapters/salesforce.js';
import { createMailchimpClient, mailchimpMembers } from './crm/adapters/mailchimp.js';
import { createKlaviyoClient, klaviyoProfiles } from './crm/adapters/klaviyo.js';
import { createHighLevelClient, highlevelSearchContacts } from './crm/adapters/highlevel.js';
import { createConversionsHub } from './conversions/hub.js';
import { HUB_PLATFORM_IDS } from './conversions/platforms.js';
import { HUB_ATTRIBUTION_MODELS } from './conversions/event.js';

const GROUP = 'crm';
const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const READ_OPEN = { readOnlyHint: true, destructiveHint: false, openWorldHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const DELETE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

const CRMS = ['hubspot', 'salesforce', 'mailchimp', 'klaviyo', 'highlevel'];
const CRM_LABEL = { hubspot: 'HubSpot', salesforce: 'Salesforce', mailchimp: 'Mailchimp', klaviyo: 'Klaviyo', highlevel: 'HighLevel', contacts: 'the local contact book' };
const CRM_ENV = { hubspot: ['HUBSPOT_ACCESS_TOKEN', 'accessToken'], mailchimp: ['MAILCHIMP_API_KEY', 'apiKey'], klaviyo: ['KLAVIYO_API_KEY', 'apiKey'] };
const CRM_NEEDS = {
  hubspot: '{ hubspot: { accessToken } } (a private-app token) or set HUBSPOT_ACCESS_TOKEN',
  salesforce: '{ salesforce: { instanceUrl, accessToken, refreshToken, clientId, clientSecret } }',
  mailchimp: '{ mailchimp: { apiKey, audienceId } } or set MAILCHIMP_API_KEY',
  klaviyo: '{ klaviyo: { apiKey, listId? } } (a private key) or set KLAVIYO_API_KEY',
  highlevel: '{ highlevel: { accessToken, locationId, refreshToken?, clientId?, clientSecret? } }',
};
const FACTORY = { hubspot: createHubSpotClient, salesforce: createSalesforceClient, mailchimp: createMailchimpClient, klaviyo: createKlaviyoClient, highlevel: createHighLevelClient };

const str = (v) => (v == null ? '' : String(v));
const clip = (v, n) => { const s = str(v).replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const bad = (msg) => Object.assign(new Error(msg), { status: 400, userInput: true });
/** A pure helper's { ok:false, error } answer becomes an error the agent reads. */
const must = (r) => { if (r && (r.ok === false || (r.error && Object.keys(r).length === 1))) throw bad(r.error || 'That was refused.'); return r; };
const daySec = (v, end = false) => {
  if (v == null || v === '') return undefined;
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? `${v}T00:00:00Z` : str(v));
  if (!Number.isFinite(t)) throw bad(`"${clip(v, 40)}" is not a date. Use YYYY-MM-DD.`);
  return Math.floor(t / 1000) + (end && /^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? 86400 : 0);
};

const contactLine = (c) => `${c.id} ${c.name || '(no name)'}${c.company ? ` · ${c.company}` : ''}${c.emails?.length ? ` · ${c.emails[0]}` : ''}${c.phones?.length ? ` · ${c.phones[0]}` : ''}${c.tags?.length ? ` · tags: ${c.tags.join(', ')}` : ''}`;
const dealLine = (d) => `${d.id} ${d.name} · ${d.stage}${d.value != null ? ` · ${d.value} ${d.currency || ''}`.trimEnd() : ''}${d.closeDate ? ` · closes ${d.closeDate}` : ''}`;

const CONTACT_PROPS = {
  name: { type: 'string' }, first_name: { type: 'string' }, last_name: { type: 'string' }, company: { type: 'string' },
  email: { type: 'string', description: 'One address, or several separated by commas.' },
  phone: { type: 'string', description: 'With its country code, like +14155550123.' },
  channels: { type: 'array', items: { type: 'object', properties: { platform: { type: 'string', enum: Object.keys(CONTACT_PLATFORMS) }, id: { type: 'string' }, handle: { type: 'string' } }, required: ['platform'], additionalProperties: false }, description: 'Messaging channels the person is on, by id or handle.' },
  tags: { type: 'array', items: { type: 'string' } },
  fields: { type: 'object', description: 'Custom fields, by name. A defined field is checked against its type.' },
  notes: { type: 'string' },
  subscribed: { type: 'boolean' },
};

export function createCrmTools(opts = {}) {
  const o = opts || {};
  const env = o.env || (typeof process !== 'undefined' ? process.env : {}) || {};
  const workspace = o.workspace || 'default';
  let store = null;
  const theStore = () => (store ||= o.store || memoryStore());
  let book = null, deals = null, leads = null, hub = null;
  const contactBook = () => (book ||= o.contactBook || createContactBook({ store: theStore(), workspace }));
  const dealBoard = () => (deals ||= o.dealBoard || createDealBoard({ store: theStore(), workspace }));
  const leadBoard = () => (leads ||= o.leadBoard || createLeadBoard({ store: theStore(), workspace }));
  const conversionsHub = () => {
    if (hub) return hub;
    const c = o.conversions;
    hub = c && typeof c.send === 'function' ? c : createConversionsHub({ fetch: o.fetch, ...(c && typeof c === 'object' ? c : {}) });
    return hub;
  };

  const clients = {};
  const configOf = (provider) => {
    const given = o[provider];
    if (given) return given;
    const [envName, key] = CRM_ENV[provider] || [];
    return envName && env[envName] ? { [key]: env[envName] } : null;
  };
  const crmClient = (provider) => {
    if (!CRMS.includes(provider)) throw bad(`provider must be one of ${CRMS.join(', ')}.`);
    if (clients[provider]) return clients[provider];
    const cfg = configOf(provider);
    if (!cfg) throw Object.assign(new Error(`${CRM_LABEL[provider]} is not connected. Configure it with getTools(${CRM_NEEDS[provider]}).`), { status: 401, connector: provider });
    const isClient = typeof cfg.api === 'function' || typeof cfg.request === 'function';
    clients[provider] = isClient ? cfg : FACTORY[provider]({ ...(o.fetch ? { fetch: o.fetch } : {}), ...cfg });
    return clients[provider];
  };
  const defaultOf = (provider, key) => { const cfg = o[provider]; return cfg && typeof cfg === 'object' ? cfg[key] : undefined; };

  const fetchPage = o.fetchPage || (async (url) => {
    const f = o.fetch || globalThis.fetch;
    const host = new URL(url).hostname;
    if (/^(?:localhost|[\d.]+|\[.*\])$/i.test(host) || !host.includes('.')) return { ok: false };
    const r = await f(url, { redirect: 'follow', headers: { accept: 'text/html' }, signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined });
    if (!r.ok) return { ok: false };
    return { ok: true, html: (await r.text()).slice(0, 2_000_000) };
  });

  const tools = [
    {
      name: 'crm_list_contacts',
      core: true,
      description: 'List or search the workspace\'s contacts (one list across email, SMS, WhatsApp, Instagram, Messenger and more). Filter by text, tag, channel, source, custom field values or opt-out. Use it to find who to follow up with or to check a person is already there.',
      inputSchema: { type: 'object', properties: {
        search: { type: 'string', description: 'Matches name, company, email, phone or handle.' }, tag: { type: 'string' },
        platform: { type: 'string', description: 'Only contacts reachable on this channel (email, sms, whatsapp, instagram…).' },
        source: { type: 'string', description: 'Where they came from: manual, import, lead_form, hubspot…' },
        subscribed: { type: 'boolean' }, optedOut: { type: 'string', description: 'Only contacts who opted out of this channel.' },
        customFields: { type: 'object', description: 'Custom field values to match, by field name.' },
        limit: { type: 'integer', minimum: 1, maximum: 500 }, offset: { type: 'integer', minimum: 0 },
      }, additionalProperties: false },
      annotations: READ,
      run: (a = {}) => contactBook().list(a),
      summarize: (r) => `${r.matched} of ${r.total} contacts match${r.nextOffset ? ` (next offset ${r.nextOffset})` : ''}:\n${r.contacts.slice(0, 25).map(contactLine).join('\n')}${r.contacts.length > 25 ? `\n…and ${r.contacts.length - 25} more on this page` : ''}`,
    },
    {
      name: 'crm_get_contact',
      description: 'Read one contact in full: identities, channels and which of them a message can reach, consent per channel, tags, custom fields, notes and where they came from. Look it up by contact id, email, phone, "platform:id" or "@handle".',
      inputSchema: { type: 'object', properties: { ref: { type: 'string', description: 'Contact id, email, phone, "instagram:<id>" or "@handle".' } }, required: ['ref'], additionalProperties: false },
      annotations: READ,
      run: async (a) => { const c = await contactBook().get(a.ref); if (!c) throw Object.assign(new Error(`No contact matches "${clip(a.ref, 80)}".`), { status: 404 }); return c; },
    },
    {
      name: 'crm_create_contacts',
      core: true,
      description: 'Add one or more contacts. A row that shares an email, phone or channel id with an existing contact updates that contact instead of creating a duplicate (and a row bridging two contacts merges them). Each row needs an email, a phone or a channel.',
      inputSchema: { type: 'object', properties: {
        contacts: { type: 'array', minItems: 1, maxItems: 1000, items: { type: 'object', properties: CONTACT_PROPS, additionalProperties: true } },
        source: { type: 'string', description: 'Where these came from (default manual).' },
      }, required: ['contacts'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => contactBook().upsert(a.contacts, { source: a.source || 'manual' }),
      summarize: (r) => `Created ${r.created.length}, updated ${r.updated.length}, merged ${r.merged.length}, skipped ${r.skipped.length}.${r.skipped.length ? `\nSkipped: ${r.skipped.slice(0, 5).map((s) => `${s.row}: ${s.why}`).join('; ')}` : ''}${r.ids.filter(Boolean).length ? `\nIds: ${r.ids.filter(Boolean).slice(0, 20).join(', ')}` : ''}`,
    },
    {
      name: 'crm_update_contact',
      description: 'Change one contact: name, company, add emails, phones or channels, tags (added, or replaced with replaceTags), custom fields, notes or subscribed. Find it by id, email, phone or handle.',
      inputSchema: { type: 'object', properties: { ref: { type: 'string', description: 'Contact id, email, phone, "platform:id" or "@handle".' }, ...CONTACT_PROPS, replaceTags: { type: 'boolean', description: 'Replace the tags instead of adding to them.' } }, required: ['ref'], additionalProperties: false },
      annotations: WRITE,
      run: async (a) => {
        const { ref, ...changes } = a;
        const raw = await contactBook().raw(ref);
        if (!raw) throw Object.assign(new Error(`No contact matches "${clip(ref, 80)}".`), { status: 404 });
        const r = await contactBook().upsert([{ ...changes, id: raw.id }]);
        if (r.skipped.length) throw bad(r.skipped[0].why);
        return contactBook().get(r.ids[0]);
      },
      summarize: (c) => `Updated ${contactLine(c)}`,
    },
    {
      name: 'delete_crm_contacts',
      description: 'Delete contacts from the workspace by id, email, phone or handle. This cannot be undone.',
      inputSchema: { type: 'object', properties: { refs: { type: 'array', minItems: 1, items: { type: 'string' } } }, required: ['refs'], additionalProperties: false },
      annotations: DELETE,
      run: (a) => contactBook().remove(a.refs),
      summarize: (r) => `Deleted ${r.removed.length}.${r.notFound.length ? ` Not found: ${r.notFound.join(', ')}.` : ''}`,
    },
    {
      name: 'crm_find_duplicate_contacts',
      description: 'List contacts that are probably the same person: groups that share an email, phone or channel id, and possible duplicates (same name at the same company). Nothing is merged.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: READ,
      run: () => contactBook().duplicates(),
      summarize: (r) => `${r.exact.length} group(s) share an identity, ${r.possible.length} possible.\n${[...r.exact.map((g) => `${g.key}: ${g.ids.join(', ')}`), ...r.possible.map((g) => `${g.name}${g.company ? ` @ ${g.company}` : ''}: ${g.ids.join(', ')}`)].slice(0, 30).join('\n')}`,
    },
    {
      name: 'crm_merge_contacts',
      description: 'Merge contacts you know are the same person into the oldest of them. Emails, phones, channels, tags and fields are combined and the other records are removed, so it cannot be undone.',
      inputSchema: { type: 'object', properties: { refs: { type: 'array', minItems: 2, items: { type: 'string' }, description: 'Ids, emails, phones or handles of the contacts to merge.' } }, required: ['refs'], additionalProperties: false },
      annotations: DELETE,
      run: (a) => contactBook().merge(a.refs),
      summarize: (r) => `Merged ${r.from.length} into ${r.into}: ${contactLine(r.contact)}`,
    },
    {
      name: 'crm_set_contact_consent',
      description: 'Record a contact\'s opt-in or opt-out for one channel (or "all"). This is the person\'s own record; an opt-out stops messages on that channel. Nothing is sent.',
      inputSchema: { type: 'object', properties: { ref: { type: 'string' }, platform: { type: 'string', description: 'email, sms, whatsapp, instagram… or all.' }, state: { type: 'string', enum: ['opted_in', 'opted_out'] }, note: { type: 'string' } }, required: ['ref', 'platform', 'state'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => contactBook().setConsent(a.ref, a.platform, a.state, { note: a.note || '' }),
      summarize: (c) => `${c.name || c.id}: consent ${JSON.stringify(c.consent)}`,
    },
    {
      name: 'crm_list_contact_fields',
      description: 'List the workspace\'s typed custom contact fields (text, number, date, boolean, select) and how many contacts hold a value for each.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: READ,
      run: () => contactBook().fields(),
      summarize: (list) => (list.length ? list.map((f) => `${f.slug} (${f.type}${f.options ? `: ${f.options.join('/')}` : ''}) · ${f.contactsWithValue} set`).join('\n') : 'No custom fields defined.'),
    },
    {
      name: 'crm_define_contact_field',
      description: 'Define a typed custom contact field, so its values are checked and stored in one spelling ("1,200" becomes 1200, "yes" becomes true).',
      inputSchema: { type: 'object', properties: { name: { type: 'string' }, type: { type: 'string', enum: FIELD_TYPES }, options: { type: 'array', items: { type: 'string' }, description: 'The choices of a select field.' } }, required: ['name', 'type'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => contactBook().defineField(a),
    },

    {
      name: 'crm_list_deals',
      core: true,
      description: 'List deals in the pipeline, newest change first. Filter by stage, contact, owner, open or closed, or a word in the name.',
      inputSchema: { type: 'object', properties: { stage: { type: 'string' }, contactId: { type: 'string' }, ownerId: { type: 'string' }, open: { type: 'boolean', description: 'true: only open deals; false: only won or lost.' }, search: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 500 } }, additionalProperties: false },
      annotations: READ,
      run: async (a = {}) => { const { limit = 100, ...f } = a; const all = await dealBoard().list(f); return { count: all.length, deals: all.slice(0, limit) }; },
      summarize: (r) => `${r.count} deal(s):\n${r.deals.slice(0, 30).map(dealLine).join('\n')}`,
    },
    {
      name: 'crm_pipeline_summary',
      description: 'The pipeline at a glance: the stages with their win probabilities, and per stage the deal count, value and probability-weighted value per currency, plus open, won and lost totals and the win rate.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: READ,
      run: async () => ({ stages: await dealBoard().stages(), ...(await dealBoard().totals()) }),
    },
    {
      name: 'crm_create_deal',
      description: 'Create a deal in the pipeline, optionally with a value and currency, the contacts it belongs to, an owner and an expected close date. It starts in the first open stage unless a stage is named.',
      inputSchema: { type: 'object', properties: { name: { type: 'string' }, stage: { type: 'string' }, value: { type: 'number', minimum: 0 }, currency: { type: 'string', description: 'A 3-letter code such as USD.' }, contactIds: { type: 'array', items: { type: 'string' } }, ownerId: { type: 'string' }, closeDate: { type: 'string', description: 'YYYY-MM-DD' }, notes: { type: 'string' }, source: { type: 'string' } }, required: ['name'], additionalProperties: false },
      annotations: WRITE,
      run: async (a) => { const r = await dealBoard().create(a); return r.deal; },
      summarize: (d) => `Created ${dealLine(d)}`,
    },
    {
      name: 'crm_update_deal',
      description: 'Change a deal: move it to another stage (its history is kept; won and lost close it), or change its name, value, currency, contacts, owner, close date or notes.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' }, stage: { type: 'string' }, reason: { type: 'string', description: 'Why it moved, kept in the history.' }, name: { type: 'string' }, value: { type: ['number', 'null'], minimum: 0 }, currency: { type: 'string' }, contactIds: { type: 'array', items: { type: 'string' } }, ownerId: { type: 'string' }, closeDate: { type: 'string' }, notes: { type: 'string' } }, required: ['id'], additionalProperties: false },
      annotations: WRITE,
      run: async (a) => {
        const { id, stage, reason, ...rest } = a;
        const board = dealBoard();
        const cur = await board.get(id);
        if (!cur) throw Object.assign(new Error(`No deal "${clip(id, 60)}".`), { status: 404 });
        let moved = null;
        if (stage != null && stage !== '' && stage !== cur.stage) moved = await board.move(id, stage, { value: rest.value, currency: rest.currency, reason: reason || '' });
        const others = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
        if (Object.keys(others).length) await board.update(id, others);
        return { deal: await board.get(id), ...(moved ? { moved: { from: moved.from, to: moved.deal.stage } } : {}) };
      },
      summarize: (r) => `${r.moved ? `Moved ${r.moved.from} → ${r.moved.to}. ` : ''}${dealLine(r.deal)}`,
    },
    {
      name: 'delete_crm_deal',
      description: 'Delete a deal from the pipeline. This cannot be undone; to close a deal, move it to won or lost instead.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
      annotations: DELETE,
      run: async (a) => { const r = await dealBoard().remove(a.id); return { deleted: r.deal.id, name: r.deal.name }; },
    },
    {
      name: 'crm_set_pipeline_stages',
      description: 'Replace the pipeline\'s stages (in order, each with a win probability from 0 to 1; mark a closed stage with closed: "won" or "lost"). A stage that still holds deals can be dropped only with moveTo, the stage they move to.',
      inputSchema: { type: 'object', properties: {
        stages: { type: 'array', minItems: 1, items: { type: 'object', properties: { id: { type: 'string' }, label: { type: 'string' }, probability: { type: 'number', minimum: 0, maximum: 1 }, closed: { type: 'string', enum: ['won', 'lost'] } }, additionalProperties: false } },
        moveTo: { type: 'string' },
      }, required: ['stages'], additionalProperties: false },
      annotations: WRITE,
      run: async (a) => { const r = await dealBoard().setStages(a.stages, { moveTo: a.moveTo || '' }); return { stages: await dealBoard().stages(), moved: r.moved }; },
      summarize: (r) => `Stages: ${r.stages.map((s) => s.id).join(' → ')}${r.moved ? ` (${r.moved} deal(s) moved)` : ''}`,
    },

    {
      name: 'crm_set_lead_status',
      description: `Set a lead's status (${LEAD_STATUSES.join(', ')}), optionally with its value, so lead-form leads from ads can be worked like a pipeline. Name the lead by platform and its id on that platform.`,
      inputSchema: { type: 'object', properties: { platform: { type: 'string', description: 'meta, linkedin, tiktok, x, snapchat, chatgpt or web.' }, leadId: { type: 'string' }, status: { type: 'string', enum: LEAD_STATUSES }, value: { type: 'number', minimum: 0 }, currency: { type: 'string' } }, required: ['platform', 'leadId', 'status'], additionalProperties: false },
      annotations: WRITE,
      run: (a, ctx) => leadBoard().setStatus(a, { by: str(ctx?.account?.id || ctx?.account || '') }),
      summarize: (r) => `${r.key}: ${r.previous ? `${r.previous} → ` : ''}${r.status}${r.value != null ? ` (${r.value} ${r.currency})` : ''}`,
    },
    {
      name: 'crm_list_leads',
      description: 'List leads with their status and counts per status: leads from the workspace\'s own forms, plus any lead rows you pass from ad platforms (each { platform, id, … }). Filter by status, platform or text.',
      inputSchema: { type: 'object', properties: { leads: { type: 'array', items: { type: 'object' }, description: 'Lead rows read from ad platforms, to join the stored statuses onto.' }, status: { type: 'string', enum: LEAD_STATUSES }, platform: { type: 'string' }, search: { type: 'string' } }, additionalProperties: false },
      annotations: READ,
      run: (a = {}) => leadBoard().list(Array.isArray(a.leads) ? a.leads : [], { status: a.status || '', platform: a.platform || '', search: a.search || '' }),
      summarize: (r) => `${r.total} lead(s): ${Object.entries(r.counts || {}).map(([k, v]) => `${k} ${v}`).join(', ')}\n${(r.leads || []).slice(0, 25).map((l) => `${l.platform}:${l.id} ${l.name || l.email || ''} · ${l.status || 'new'}`).join('\n')}`,
    },
    {
      name: 'crm_find_leads',
      core: true,
      description: `Find companies and people showing a buying signal right now (hiring for a role, starting new ads, raising money, asking for recommendations in public posts), merged into one row per company. Give keywords, competitors or explicit signals [{ type, query }]; a plain description needs a configured planner. Signal types: ${SIGNAL_TYPE_NAMES.join(', ')}.`,
      inputSchema: { type: 'object', properties: {
        description: { type: 'string', description: 'Who the business sells to.' },
        keywords: { type: 'array', items: { type: 'string' } }, competitors: { type: 'array', items: { type: 'string' } },
        signals: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: SIGNAL_TYPE_NAMES }, query: { type: 'string' }, days: { type: 'integer' } }, required: ['type', 'query'], additionalProperties: false } },
        types: { type: 'array', items: { type: 'string', enum: SIGNAL_TYPE_NAMES } },
        country: { type: 'string', description: 'Two-letter code.' }, language: { type: 'string' }, audience: { type: 'string', enum: ['business', 'consumer', 'any'] },
        companiesOnly: { type: 'boolean' }, days: { type: 'integer', minimum: 1 }, limit: { type: 'integer', minimum: 1 }, maxLookups: { type: 'integer', minimum: 1 },
      }, additionalProperties: false },
      annotations: READ_OPEN,
      run: async (a = {}) => {
        if (typeof o.leadSource !== 'function') throw Object.assign(new Error('Lead signals need a lead source. Configure it with getTools({ leadSource: async (lookup, ctx) => rows }) (and leadPlanner to plan from a plain description).'), { status: 501 });
        return must(await findLeads(a, { source: o.leadSource, plan: typeof o.leadPlanner === 'function' ? o.leadPlanner : null }));
      },
      summarize: (r) => `${r.found} lead(s) from ${r.lookups.ran.length} lookup(s)${r.lookups.failed.length ? `, ${r.lookups.failed.length} failed (${r.lookups.failed.map((f) => `${f.type}: ${f.why}`).slice(0, 3).join('; ')})` : ''}${r.lookups.skipped.length ? `, ${r.lookups.skipped.length} skipped by the budget` : ''}:\n${(r.leads || []).slice(0, 20).map(leadLine).join('\n')}`,
    },
    {
      name: 'crm_score_leads',
      description: 'Score lead rows (from crm_find_leads, or your own { company, domain|website, about, signal }) for fit against who you sell to: audience, industry, company size, country and the tags a homepage loads. A row is dropped only on evidence against it; missing evidence is reported as unverified.',
      inputSchema: { type: 'object', properties: {
        rows: { type: 'array', minItems: 1, items: { type: 'object' } },
        description: { type: 'string', description: 'Who the business sells to.' }, audience: { type: 'string', enum: ['business', 'consumer', 'any'] },
        industry: { type: 'string' }, size: { type: 'string', description: 'A range such as 11-50.' }, country: { type: 'string' },
        uses: { type: 'array', items: { type: 'string' }, description: 'Tags the homepage must carry (meta_pixel, …).' }, companiesOnly: { type: 'boolean' }, limit: { type: 'integer', minimum: 1 },
      }, required: ['rows'], additionalProperties: false },
      annotations: READ,
      run: (a) => {
        const { rows, ...ask } = a;
        const { ctx } = must(buildFitContext(ask));
        const prepared = rows.map((r) => ({ ...r, website: r.website || r.domain || '', signal: r.signal && typeof r.signal === 'object' ? r.signal : { type: str(r.signalType), source: '', url: '', why: '' } }));
        return judgeRows(prepared, ctx);
      },
      summarize: (r) => `${r.found} compan(ies) fit, ${r.peopleFound} people.${Object.keys(r.dropped || {}).length ? ` Dropped: ${Object.entries(r.dropped).map(([k, d]) => `${d.count} ${k}`).join(', ')}.` : ''}\n${r.companies.map((c) => `[${c.id}] ${c.company || c.domain} · fit ${c.fit} · ${(c.fitWhy || []).join(', ')}`).join('\n')}`,
    },
    {
      name: 'crm_find_company_contacts',
      description: 'Read companies\' own websites for the business addresses they publish (mailto links and role addresses like sales@ or hello@), where each was found, and any "no solicitation" note. Nothing is guessed or tested against a mail server.',
      inputSchema: { type: 'object', properties: {
        domain: { type: 'string' }, company: { type: 'string' },
        companies: { type: 'array', items: { type: 'object', properties: { domain: { type: 'string' }, company: { type: 'string' } }, additionalProperties: false } },
      }, additionalProperties: false },
      annotations: READ_OPEN,
      run: async (a = {}) => {
        const t = must(contactTargets(a));
        const companies = [];
        for (const target of t.targets) companies.push(await readCompanyContacts(target, { fetchPage }));
        return { companies, noSite: t.noSite, rule: HANDOFF_RULE };
      },
      summarize: (r) => `${r.companies.map((c) => `${c.domain}: ${c.status}${c.contacts.length ? ` · ${c.contacts.map((x) => x.email).join(', ')}` : ''}${c.noSolicitation ? ' · NO SOLICITATION NOTE' : ''}`).join('\n')}\n${r.rule}`,
    },

    {
      name: 'crm_list_connected_contacts',
      description: 'List or search contacts in a connected CRM or email platform (HubSpot, Salesforce, Mailchimp, Klaviyo, HighLevel), with the user\'s own credentials. Use cursor / offset / page from the previous answer for the next page.',
      inputSchema: { type: 'object', properties: {
        provider: { type: 'string', enum: CRMS }, search: { type: 'string' }, email: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 },
        cursor: { type: 'string', description: 'HubSpot "after" or Klaviyo cursor.' }, offset: { type: 'integer', minimum: 0 }, page: { type: 'integer', minimum: 1 },
        object: { type: 'string', enum: ['contact', 'lead', 'account', 'opportunity'], description: 'Salesforce object (default contact).' },
        audienceId: { type: 'string', description: 'Mailchimp audience (default: the configured one).' },
      }, required: ['provider'], additionalProperties: false },
      annotations: READ_OPEN,
      run: async (a) => {
        const c = crmClient(a.provider);
        if (a.provider === 'hubspot') return { provider: 'hubspot', ...(await hubspotListContacts(c, { limit: a.limit, search: a.search || a.email || '', after: a.cursor })) };
        if (a.provider === 'salesforce') return { provider: 'salesforce', ...(await sfList(c, { object: a.object || 'contact', search: a.search, email: a.email, limit: a.limit, offset: a.offset })) };
        if (a.provider === 'mailchimp') {
          const audienceId = a.audienceId || defaultOf('mailchimp', 'audienceId');
          if (!audienceId) throw bad('Mailchimp needs audienceId: pass it, or configure mailchimp.audienceId.');
          return { provider: 'mailchimp', ...(await mailchimpMembers(c, { audienceId, limit: a.limit, offset: a.offset })) };
        }
        if (a.provider === 'klaviyo') return { provider: 'klaviyo', ...(await klaviyoProfiles(c, { email: a.email, limit: a.limit, cursor: a.cursor })) };
        return { provider: 'highlevel', ...(await highlevelSearchContacts(c, { email: a.email, q: a.search, limit: a.limit, page: a.page })) };
      },
      summarize: (r) => {
        const rows = r.contacts || r.records || r.members || r.profiles || [];
        return `${CRM_LABEL[r.provider]}: ${rows.length} row(s)\n${rows.slice(0, 25).map((x) => [x.id, x.name || [x.firstName, x.lastName].filter(Boolean).join(' '), x.email].filter(Boolean).join(' · ')).join('\n')}`;
      },
    },
    {
      name: 'send_leads_to_crm',
      core: true,
      description: 'Push lead-form leads (Meta, LinkedIn, TikTok, X, Snapchat, ChatGPT Ads, a site form) or plain people into a connected CRM or email platform, or into the local contact book, once each: leads already synced are skipped. dryRun reports what would sync and writes nothing.',
      inputSchema: { type: 'object', properties: {
        destination: { type: 'string', enum: [...CRMS, 'contacts'] },
        leads: { type: 'array', minItems: 1, items: { type: 'object' }, description: `Either { platform (${LEAD_PLATFORM_IDS.join(', ')}), lead } as the platform returned it, or a person { email, phone, firstName, lastName, company, note }.` },
        dryRun: { type: 'boolean' },
        audienceId: { type: 'string', description: 'Mailchimp audience.' }, listId: { type: 'string', description: 'Klaviyo list to add them to.' },
        consented: { type: 'boolean', description: 'Mailchimp: add as subscribed only when they gave marketing consent.' },
        tags: { type: 'array', items: { type: 'string' } },
      }, required: ['destination', 'leads'], additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, outward: true },
      gate: (a) => (a?.dryRun ? null : { kind: 'outward', summary: `This writes ${Array.isArray(a?.leads) ? a.leads.length : 0} lead(s) into ${CRM_LABEL[a?.destination] || a?.destination}.` }),
      run: async (a, ctx) => {
        const dest = (() => {
          if (a.destination === 'contacts') return contactBookDestination(contactBook());
          const c = crmClient(a.destination);
          if (a.destination === 'hubspot') return hubspotDestination(c);
          if (a.destination === 'salesforce') return salesforceDestination(c);
          if (a.destination === 'mailchimp') {
            const audienceId = a.audienceId || defaultOf('mailchimp', 'audienceId');
            if (!audienceId) throw bad('Mailchimp needs audienceId: pass it, or configure mailchimp.audienceId.');
            return mailchimpDestination(c, { audienceId, consented: a.consented === true, tags: a.tags || [] });
          }
          if (a.destination === 'klaviyo') return klaviyoDestination(c, { listId: a.listId || defaultOf('klaviyo', 'listId') || '' });
          return highlevelDestination(c, { tags: a.tags || [] });
        })();
        const rows = a.leads.map((x, i) => {
          if (x && x.platform && x.lead) return x;
          if (x && x.key && 'email' in x) return x;
          const email = str(x?.email).trim().toLowerCase();
          const phone = str(x?.phone).trim();
          return { key: `manual:${email || phone || i}`, platform: 'manual', email, phone, firstName: str(x?.firstName), lastName: str(x?.lastName), company: str(x?.company), note: str(x?.note || 'Added by agent'), synthetic: false };
        });
        return syncLeads(rows, { destination: dest, store: theStore(), workspace, dryRun: a.dryRun === true, account: ctx?.account?.id || ctx?.account || null });
      },
      summarize: (r) => `${r.dryRun ? 'DRY RUN: ' : ''}${r.gathered} lead(s) for ${r.destination}. ${Object.entries(r.perPlatform).map(([p, c]) => `${p}: ${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(', ')}`).join('; ')}${r.stoppedEarly ? ` Stopped early: ${r.stoppedEarly.why}` : ''}`,
    },
    {
      name: 'crm_hubspot_deals_report',
      description: 'Report on HubSpot deals created in a date range (default the last 90 days): count, value, won and lost per pipeline and stage, by originating campaign and by owner.',
      inputSchema: { type: 'object', properties: { since: { type: 'string', description: 'YYYY-MM-DD' }, until: { type: 'string', description: 'YYYY-MM-DD' } }, additionalProperties: false },
      annotations: READ_OPEN,
      run: (a = {}) => hubspotDealsReport(crmClient('hubspot'), a),
    },

    {
      name: 'send_conversions',
      description: 'Send conversion events (Purchase, Lead, CompleteRegistration…) server-to-server to every configured ad platform and analytics destination at once, with each platform\'s hashing and dedupe. Each event needs eventName and eventId. validateOnly checks the events where a platform supports it and records nothing; forward:false only records them.',
      inputSchema: { type: 'object', properties: {
        events: { type: 'array', minItems: 1, maxItems: 1000, items: { type: 'object', properties: {
          eventName: { type: 'string' }, eventId: { type: 'string', description: 'Your order or lead id: the one id platforms deduplicate on.' },
          eventTime: { type: ['string', 'number'], description: 'Unix seconds or an ISO date; default now.' },
          value: { type: 'number', minimum: 0 }, currency: { type: 'string' }, sourceUrl: { type: 'string' }, actionSource: { type: 'string' },
          user: { type: 'object', description: '{ email, phone, firstName, lastName, externalId, ipAddress, userAgent, clickIds }' },
        }, required: ['eventName', 'eventId'], additionalProperties: true } },
        destinations: { type: 'array', items: { type: 'string' }, description: 'Saved destination ids; default every saved destination.' },
        validateOnly: { type: 'boolean' }, testCode: { type: 'string', description: 'A platform test-events code.' }, forward: { type: 'boolean' }, resend: { type: 'boolean' },
      }, required: ['events'], additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, outward: true },
      gate: (a) => (a?.validateOnly === true || a?.forward === false ? null : { kind: 'outward', summary: `This sends ${Array.isArray(a?.events) ? a.events.length : 0} conversion event(s) to your ad platforms.` }),
      run: (a) => conversionsHub().send({ ...a, source: 'agent' }),
      summarize: (r) => `${r.note}\n${r.destinations.map((d) => `${d.platformLabel}${d.label ? ` (${d.label})` : ''} [${d.mode}]: sent ${d.eventsSent}, accepted ${d.eventsAccepted ?? '?'}${d.eventsSkipped ? `, skipped ${d.eventsSkipped}` : ''}${d.error ? ` · ERROR ${d.error}` : ''}${d.note ? ` · ${d.note}` : ''}`).join('\n')}`,
    },
    {
      name: 'conversions_list_destinations',
      description: 'List the destinations conversion events are sent to (ad platforms, analytics and CRMs), with their ids, settings and which events each takes.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: READ,
      run: () => conversionsHub().listDestinations(),
    },
    {
      name: 'conversions_add_destination',
      description: `Add a destination conversion events are sent to: ${HUB_PLATFORM_IDS.join(', ')}. Platform settings go in config (meta: pixelId; google_ads: conversionActionId, customerId; linkedin: conversionId; google_analytics: measurementId, apiSecret…). Access tokens come from the host's credential store, not from this call. LinkedIn and Google Ads need eventNames.`,
      inputSchema: { type: 'object', properties: { platform: { type: 'string', enum: HUB_PLATFORM_IDS }, label: { type: 'string' }, config: { type: 'object' }, eventNames: { type: 'array', items: { type: 'string' } }, eventMap: { type: 'object', description: 'Your event name → the platform\'s event name.' } }, required: ['platform'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => conversionsHub().addDestination({ platform: a.platform, label: a.label, config: a.config || {}, eventNames: a.eventNames, eventMap: a.eventMap }),
    },
    {
      name: 'delete_conversions_destination',
      description: 'Remove a conversions destination by id, so events stop going there.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
      annotations: DELETE,
      run: (a) => conversionsHub().removeDestination(a.id),
    },
    {
      name: 'conversions_report',
      description: 'Read the stored conversion events: recent events, one customer\'s journey, top customers, the touch paths before conversions, lifetime value by first-purchase month, attribution of sales and leads to campaigns (last_click, first_touch, linear, position_based, time_decay), or delivery accuracy per destination.',
      inputSchema: { type: 'object', properties: {
        view: { type: 'string', enum: ['events', 'journey', 'customers', 'paths', 'ltv', 'attribution', 'accuracy'] },
        since: { type: 'string', description: 'YYYY-MM-DD' }, until: { type: 'string', description: 'YYYY-MM-DD' }, limit: { type: 'integer', minimum: 1, maximum: 500 },
        email: { type: 'string', description: 'journey: whose.' }, phone: { type: 'string' }, externalId: { type: 'string' }, customer: { type: 'string', description: 'journey: a customer key from an earlier answer.' },
        model: { type: 'string', enum: HUB_ATTRIBUTION_MODELS },
      }, required: ['view'], additionalProperties: false },
      annotations: READ,
      run: async (a) => {
        const h = conversionsHub();
        const range = { ...(a.since ? { from: daySec(a.since) } : {}), ...(a.until ? { to: daySec(a.until, true) } : {}) };
        if (a.view === 'events') return { events: await h.events({ limit: a.limit || 50 }) };
        if (a.view === 'journey') {
          const j = await h.journey({ email: a.email, phone: a.phone, externalId: a.externalId, customer: a.customer });
          if (j == null) throw bad('Name the customer: email, phone, externalId or customer.');
          return j;
        }
        if (a.view === 'customers') return h.customers({ ...range, ...(a.limit ? { limit: a.limit } : {}) });
        if (a.view === 'paths') return h.paths({ ...range, ...(a.limit ? { limit: a.limit } : {}) });
        if (a.view === 'ltv') return h.ltv({ ...(a.since ? { fromMonth: str(a.since).slice(0, 7) } : {}), ...(a.until ? { toMonth: str(a.until).slice(0, 7) } : {}) });
        if (a.view === 'accuracy') return h.accuracy(range);
        return must(await h.attribute({ ...range, ...(a.model ? { model: a.model } : {}) }));
      },
    },
  ];
  return tools.map((t) => ({ group: GROUP, core: false, ...t }));
}

export function getTools(opts) { return createCrmTools(opts); }
