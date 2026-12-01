import { createMemoryStore } from './store.js';
import { createSuppressionList, SUPPRESS_SOURCES } from './suppression.js';
import { createDripBrake } from './brake.js';
import { createSender, EmailRefused } from './send.js';
import { createClaimStore } from './send-once.js';
import { createOutreach } from './outreach.js';
import { createFeedbackProcessor } from './feedback.js';
import { verifyEmails, verdictLine } from './verify.js';
import { classifyBounce, BOUNCE_TYPES } from './bounce.js';
import { normalizeEvents } from './events.js';
import { sequenceSummary } from './sequences.js';
import { COMMERCIAL_PURPOSES } from './compliance.js';
import { LEAD_STATUSES } from './leads.js';
import { createProvider, providerFromCredentials, PROVIDER_NAMES } from './providers/index.js';

const GROUP = 'email';
const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const ADDRESSES = { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }], description: 'One address ("Bob <bob@example.com>" works) or a list.' };
const MAILBOX = { type: 'object', properties: { provider: { type: 'string', enum: PROVIDER_NAMES }, account: { type: 'string' }, address: { type: 'string' } }, required: ['provider', 'account'], additionalProperties: false, description: 'A connected mailbox: { provider, account, address }.' };
const EVENT_PROVIDERS = ['sendgrid', 'resend', 'postmark', 'mailgun', 'ses'];

const NO_SENDER = `No sending account is connected. Configure the email tools with getTools({ provider }) using an adapter from @hermoso/email/providers (${PROVIDER_NAMES.join(', ')}), or with { credentialStore, providerName, account } so the user's own credentials are read at call time.`;
const lines = (list, max, fmt) => (list.length ? list.slice(0, max).map(fmt).join('\n') + (list.length > max ? `\n…and ${list.length - max} more` : '') : '');
const time = (ms) => (ms ? new Date(ms).toISOString() : '');

export function createEmailTools(opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const once = (fn) => { let v; let done = false; return () => { if (!done) { v = fn(); done = true; } return v; }; };
  const clock = typeof o.now === 'function' ? { now: o.now } : {};
  const store = once(() => o.store || createMemoryStore());
  const suppression = once(() => o.suppression || createSuppressionList({ store: store(), softToHard: o.softToHard || null, ...clock }));
  const brake = once(() => o.brake || createDripBrake({ store: store(), limits: o.limits || {}, capFor: o.capFor || null, ...clock }));
  const claims = once(() => o.claims || createClaimStore({ store: store(), ...clock }));
  const feedback = once(() => o.feedback || createFeedbackProcessor({ store: store(), suppression: suppression() }));
  const outreach = once(() => o.outreach || createOutreach({ store: store(), namespace: o.namespace || 'outreach', mailboxes: o.mailboxes || {}, suppression: suppression(), brake: brake(), claims: claims(), identity: o.identity || null, unsubscribe: o.unsubscribe || null, account: o.account || null, channelSender: o.channelSender || null, ...clock }));
  const domainCache = once(() => new Map());

  const senderFor = (provider) => createSender({ provider, suppression: suppression(), brake: brake(), claims: claims(), identity: o.identity || null, unsubscribe: o.unsubscribe || null, account: o.account || null });
  const staticSender = once(() => {
    if (o.sender) return o.sender;
    const p = o.provider;
    if (!p) return null;
    if (typeof p.send === 'function') return senderFor(p);
    if (p.name) { const { name, ...config } = p; return senderFor(createProvider(name, config)); }
    throw new Error(NO_SENDER);
  });
  async function sender() {
    const s = staticSender();
    if (s) return s;
    if (o.credentialStore && o.providerName) return senderFor(await providerFromCredentials(o.credentialStore, o.account || null, o.providerName));
    throw Object.assign(new Error(NO_SENDER), { status: 401, connector: 'email' });
  }
  async function dnsDeps() {
    if (o.resolveMx && o.resolveHost) return { resolveMx: o.resolveMx, resolveHost: o.resolveHost };
    const dns = await import('node:dns/promises');
    return { resolveMx: o.resolveMx || dns.resolveMx, resolveHost: o.resolveHost || dns.resolve4 };
  }
  const seqLine = (s) => `- ${s.name} [${s.id}] ${s.status}: ${s.steps} steps, ${s.enrolled} enrolled, ${s.sentToday}/${s.paceToday} sent today${Object.keys(s.counts || {}).length ? ` (${Object.entries(s.counts).map(([k, v]) => `${v} ${k}`).join(', ')})` : ''}`;
  const saved = (r) => (r?.ok ? { ok: true, sequence: sequenceSummary(r.sequence) } : r);

  return [
    {
      name: 'send_email',
      group: GROUP,
      core: true,
      description: 'Send one email from the user\'s own connected sending account. Suppressed addresses are refused, the sending limits apply, and a marketing/bulk/outreach email gets the sender footer and one-click unsubscribe (and is refused without them). Pass an idempotencyKey so a retry never sends twice.',
      inputSchema: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Sender address. Defaults to the configured one.' },
          to: ADDRESSES, cc: ADDRESSES, bcc: ADDRESSES,
          replyTo: { type: 'string' },
          subject: { type: 'string' },
          text: { type: 'string', description: 'Plain-text body.' },
          html: { type: 'string', description: 'HTML body (optional).' },
          purpose: { type: 'string', enum: ['transactional', ...COMMERCIAL_PURPOSES], description: 'transactional (default) or a commercial purpose, which adds the unsubscribe footer and headers.' },
          oneToOne: { type: 'boolean', description: 'A personal one-to-one email rather than a mailing.' },
          bulk: { type: 'boolean', description: 'Part of a bulk send: addresses that soft-bounced recently are skipped.' },
          idempotencyKey: { type: 'string', description: 'The same key never sends twice.' },
        },
        required: ['to', 'subject'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, outward: true },
      run: async (a) => {
        const from = a.from || o.from;
        if (!from) throw new Error('A from address is needed: pass `from`, or configure getTools({ from }).');
        const s = await sender();
        try {
          const r = await s.send({ from, to: a.to, cc: a.cc, bcc: a.bcc, replyTo: a.replyTo, subject: a.subject, text: a.text, html: a.html }, { purpose: a.purpose || 'transactional', oneToOne: !!a.oneToOne, bulk: !!a.bulk, idempotencyKey: a.idempotencyKey || '' });
          return r.skipped ? { ok: true, skipped: r.skipped } : { ok: true, id: r.result?.id || null, messageId: r.result?.messageId || null, accepted: r.result?.accepted || [], rejected: r.result?.rejected || [] };
        } catch (e) {
          if (e instanceof EmailRefused) return { ok: false, notSent: true, kind: e.kind, error: e.message, ...(e.freeAt ? { freeAt: time(e.freeAt) } : {}), ...(e.gaps ? { gaps: e.gaps } : {}) };
          throw e;
        }
      },
      summarize: (r) => (r.ok ? (r.skipped ? `Not sent again: ${r.skipped.replace(/_/g, ' ')}.` : `Sent${r.accepted?.length ? ` to ${r.accepted.join(', ')}` : ''}${r.id ? ` (id ${r.id})` : ''}.${r.rejected?.length ? ` Refused: ${r.rejected.map((x) => `${x.email} (${x.kind})`).join(', ')}.` : ''}`) : `Not sent (${r.kind}): ${r.error}`),
    },
    {
      name: 'email_list_sequences',
      group: GROUP,
      core: true,
      description: 'List the email sequences with their status, steps, enrolment counts and today\'s pace. Pass an id for one sequence.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, additionalProperties: false },
      annotations: READ,
      run: async (a) => {
        const all = await outreach().sequences();
        if (a.id) { if (!all[a.id]) return { ok: false, error: `There is no sequence ${a.id}.` }; return { ok: true, sequences: [sequenceSummary(all[a.id])] }; }
        return { ok: true, sequences: Object.values(all).map((s) => sequenceSummary(s)) };
      },
      summarize: (r) => (r.ok ? (r.sequences.length ? lines(r.sequences, 20, seqLine) : 'No sequences yet.') : r.error),
    },
    {
      name: 'email_save_sequence',
      group: GROUP,
      description: 'Create an email sequence, or edit one by id. Steps are [{ subject, body, waitDays }]; a later step with no subject is sent as a reply in the same thread. Merge fields like {{first_name}} must be filled or the step is held. Creating a sequence sends nothing: leads are enrolled separately.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Edit this sequence instead of creating one.' },
          name: { type: 'string' },
          mailbox: MAILBOX,
          mailboxes: { type: 'array', items: MAILBOX, description: 'Several mailboxes, sent from in turn.' },
          steps: { type: 'array', items: { type: 'object' }, description: 'Email steps { subject, body | html, waitDays, format: markdown|text, variants? } or message steps { channel, body, waitDays }.' },
          window: { type: 'object', description: 'Sending window, e.g. { days: [1,2,3,4,5], start: "09:00", end: "17:00", timeZone }.' },
          dailyCap: { type: 'integer', description: 'Emails this sequence sends in 24 hours across its mailboxes.' },
          ramp: { type: 'object', description: 'Optional warm-up { start, days }.' },
          optOutLine: { type: 'string', description: 'The one line that tells the reader how to opt out (reworded, never removed).' },
          review: { type: 'boolean', description: 'Hold every step as a draft for a person to approve.' },
          status: { type: 'string', enum: ['active', 'paused'] },
        },
        additionalProperties: false,
      },
      annotations: WRITE,
      run: async (a) => { const { id, ...input } = a; return saved(await outreach().saveSequence(input, { id: id || null })); },
      summarize: (r) => (r.ok ? `Saved: ${seqLine(r.sequence).slice(2)}` : r.error),
    },
    {
      name: 'email_pause_sequence',
      group: GROUP,
      description: 'Pause a sequence: nothing more is sent from it until it is resumed. Enrolled leads keep their place.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
      annotations: WRITE,
      run: async (a) => saved(await outreach().saveSequence({ status: 'paused' }, { id: a.id })),
      summarize: (r) => (r.ok ? `Paused ${r.sequence.name}.` : r.error),
    },
    {
      name: 'email_resume_sequence',
      group: GROUP,
      description: 'Resume a paused sequence, so its due steps are sent again on the next run.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
      annotations: { ...WRITE, outward: true },
      run: async (a) => saved(await outreach().saveSequence({ status: 'active' }, { id: a.id })),
      summarize: (r) => (r.ok ? `Resumed ${r.sequence.name}.` : r.error),
    },
    {
      name: 'email_add_leads',
      group: GROUP,
      description: 'Add leads (rows with email, first_name, last_name, company, timezone and any extra fields) to the outreach list, de-duplicated by address. Bought or rented lists are not allowed: listConfirmed must be true to state the list was gathered properly. An unsubscribed or bounced address stays blocked.',
      inputSchema: { type: 'object', properties: { leads: { type: 'array', items: { type: 'object' } }, listConfirmed: { type: 'boolean' } }, required: ['leads', 'listConfirmed'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => outreach().addLeads(a.leads, { listConfirmed: a.listConfirmed === true }),
      summarize: (r) => (r.ok ? `${r.added.length} added, ${r.updated.length} updated, ${r.skipped.length} skipped.${r.skipped.length ? `\n${lines(r.skipped, 10, (s) => `- ${s.row}: ${s.why}`)}` : ''}` : r.error),
    },
    {
      name: 'enroll_email_leads',
      group: GROUP,
      description: 'Enrol leads (by email or lead id) in a sequence; its steps then go out on the sequence\'s schedule. Each skipped lead comes back with the reason (unsubscribed, already enrolled, already replied, suppressed…).',
      inputSchema: { type: 'object', properties: { sequenceId: { type: 'string' }, leads: { type: 'array', items: { type: 'string' } } }, required: ['sequenceId', 'leads'], additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, outward: true },
      run: (a) => outreach().enroll(a.sequenceId, a.leads),
      summarize: (r) => (r.ok ? `${r.enrolled.length} enrolled, ${r.skipped.length} skipped.${r.skipped.length ? `\n${lines(r.skipped, 10, (s) => `- ${s.lead}: ${s.why}`)}` : ''}` : r.error),
    },
    {
      name: 'send_due_sequence_emails',
      group: GROUP,
      description: 'Send every sequence step that is due now, within every sending limit (normally a scheduler does this every few minutes). Returns what was sent, held, deferred or could not be confirmed.',
      inputSchema: { type: 'object', properties: { maxSends: { type: 'integer', description: 'At most this many sends in this pass.' } }, additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, outward: true },
      run: (a) => outreach().run(a.maxSends ? { maxSends: a.maxSends } : {}),
      summarize: (r) => [`${r.sent.length} sent, ${r.held.length} held, ${r.waited} waiting, ${r.drafted} drafted for review, ${r.softBounced} soft-bounced, ${r.bounced} bounced, ${r.unknown.length} unconfirmed.`, lines(r.held, 10, (h) => `- held ${h.lead} (${h.sequence}): ${h.why}`), ...r.notes].filter(Boolean).join('\n'),
    },
    {
      name: 'email_stop_lead',
      group: GROUP,
      description: 'Stop a lead in every sequence and mark it (do_not_contact by default, also unsubscribed or bounced, which add the address to the suppression list; replied only stops it).',
      inputSchema: { type: 'object', properties: { lead: { type: 'string', description: 'Email or lead id.' }, status: { type: 'string', enum: LEAD_STATUSES.filter((s) => s !== 'active') } }, required: ['lead'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => outreach().stopLead(a.lead, a.status || 'do_not_contact'),
      summarize: (r) => (r.ok ? 'Stopped.' : r.error),
    },
    {
      name: 'email_set_sender_identity',
      group: GROUP,
      description: 'Set the sender name, company and postal address every outreach email carries in its footer (sequences do not send without them), and an optional https booking link for {{booking_link}}.',
      inputSchema: { type: 'object', properties: { senderName: { type: 'string' }, company: { type: 'string' }, postalAddress: { type: 'string' }, bookingLink: { type: 'string' } }, additionalProperties: false },
      annotations: WRITE,
      run: (a) => outreach().setIdentity(a),
      summarize: (r) => (r.ok ? `Sender: ${[r.identity.senderName, r.identity.company].filter(Boolean).join(', ')}; ${r.identity.postalAddress || 'no postal address yet'}.` : r.error),
    },
    {
      name: 'email_list_suppressions',
      group: GROUP,
      core: true,
      description: 'The do-not-email list (unsubscribes, hard bounces, spam complaints, provider suppressions, manual entries and @domain entries). Pass email to check one address.',
      inputSchema: { type: 'object', properties: { email: { type: 'string' } }, additionalProperties: false },
      annotations: READ,
      run: async (a) => {
        if (a.email) { const hit = await suppression().check(a.email); return { email: a.email, suppressed: !!hit, ...(hit ? { entry: hit } : {}) }; }
        return { entries: await suppression().list() };
      },
      summarize: (r) => (r.entries ? (r.entries.length ? `${r.entries.length} suppressed:\n${lines(r.entries, 25, (e) => `- ${e.entry} (${e.source}${e.reason ? `: ${e.reason}` : ''})`)}` : 'The suppression list is empty.') : r.suppressed ? `${r.email} is suppressed by ${r.entry.entry} (${r.entry.source}).` : `${r.email} is not suppressed.`),
    },
    {
      name: 'email_add_suppression',
      group: GROUP,
      description: 'Add addresses, or whole domains written "@example.com", to the do-not-email list. Nothing is ever sent to them again.',
      inputSchema: { type: 'object', properties: { entries: { type: 'array', items: { type: 'string' } }, source: { type: 'string', enum: SUPPRESS_SOURCES }, reason: { type: 'string' } }, required: ['entries'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => suppression().add(a.entries, { source: a.source || 'manual', reason: a.reason || '' }),
      summarize: (r) => `${r.added.length} added${r.skipped.length ? `, ${r.skipped.length} skipped (${r.skipped.map((s) => `${s.value}: ${s.why}`).join('; ')})` : ''}.`,
    },
    {
      name: 'remove_email_suppression',
      group: GROUP,
      description: 'Take an address or @domain off the do-not-email list, so it can be emailed again. Only do this when the person asked to hear from the sender again.',
      inputSchema: { type: 'object', properties: { entry: { type: 'string' } }, required: ['entry'], additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      run: (a) => suppression().remove(a.entry),
      summarize: (r) => (r.removed ? 'Removed from the suppression list.' : 'It was not on the suppression list.'),
    },
    {
      name: 'verify_email_addresses',
      group: GROUP,
      core: true,
      description: 'Check addresses before sending to them: syntax, whether the domain takes mail (MX), role and disposable addresses, common domain typos with a suggested fix, and duplicates. Each address comes back valid, invalid, risky or unknown with the reason. deep: true also asks whether each mailbox exists, when the host has a mailbox check configured.',
      inputSchema: { type: 'object', properties: { emails: { type: 'array', items: { type: 'string' } }, deep: { type: 'boolean' } }, required: ['emails'], additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: true },
      gate: (a) => (a?.deep === true && typeof o.deep === 'function' ? { kind: 'spend', summary: 'This runs the mailbox check on each address, which the host may charge for.' } : null),
      run: async (a) => {
        const deep = a.deep === true && typeof o.deep === 'function' ? o.deep : null;
        const out = await verifyEmails(a.emails, { ...(await dnsDeps()), isDisposable: o.isDisposable, isFree: o.isFree, domainCache: domainCache(), account: o.account || null, ...(deep ? { deep } : {}) });
        return a.deep === true && !deep ? { ...out, note: 'No mailbox check is configured, so only the domain was checked.' } : out;
      },
      summarize: (r) => [`${Object.entries(r.counts).map(([k, v]) => `${v} ${k}`).join(', ')}.`, lines(r.results, 25, (x) => `- ${verdictLine(x)}`), r.duplicates.length ? `Duplicates: ${r.duplicates.map((d) => `${d.email} x${d.times}`).join(', ')}` : '', r.note || ''].filter(Boolean).join('\n'),
    },
    {
      name: 'classify_email_bounce',
      group: GROUP,
      description: `Classify one bounce or refusal (SMTP code, enhanced status like 5.1.1, the diagnostic text, a DSN action or a provider's own bounce label) as ${BOUNCE_TYPES.join(' / ')}, with whether to suppress the address and when to retry. A full mailbox is always a soft bounce.`,
      inputSchema: { type: 'object', properties: { code: { type: 'integer' }, enhanced: { type: 'string' }, text: { type: 'string' }, action: { type: 'string' }, providerType: { type: 'string' }, complaint: { type: 'boolean' } }, additionalProperties: false },
      annotations: READ,
      run: async (a) => classifyBounce(a),
      summarize: (r) => `${r.type} (${r.reason})${r.suppress ? ': suppress the address' : ''}${r.retryable ? `: retry in ${Math.round(r.retryAfterMs / 3600_000)}h` : ''}.`,
    },
    {
      name: 'email_record_events',
      group: GROUP,
      description: `Fold a sending provider's webhook payload (${EVENT_PROVIDERS.join(', ')}) into the delivery counters and the suppression list: hard bounces, complaints and unsubscribes are suppressed, a full mailbox is only remembered. Verify the webhook's signature before passing it in.`,
      inputSchema: { type: 'object', properties: { provider: { type: 'string', enum: EVENT_PROVIDERS }, payload: { anyOf: [{ type: 'object' }, { type: 'array', items: { type: 'object' } }] }, eventId: { type: 'string', description: 'The webhook delivery id, so a redelivery is counted once.' } }, required: ['provider', 'payload'], additionalProperties: false },
      annotations: WRITE,
      run: async (a) => {
        const events = normalizeEvents(a.provider, a.payload);
        const r = await feedback().ingest(events, a.eventId ? { eventId: a.eventId } : {});
        return { events: events.map((e) => ({ kind: e.kind, to: e.to, reason: e.reason || '' })), ...r };
      },
      summarize: (r) => `${r.events.length} event(s)${r.fresh ? '' : ' (already recorded)'}; suppressed: ${r.suppressed.join(', ') || 'none'}; soft-bounced: ${r.soft.join(', ') || 'none'}.`,
    },
    {
      name: 'email_sending_status',
      group: GROUP,
      core: true,
      description: 'Deliverability status: the sending limits, how much of today\'s and this hour\'s allowance is used, which mailboxes are paused and why. Pass mailbox (and to) to ask whether one more send would go now and when a slot frees; pass campaign and sent for its bounce and complaint rates.',
      inputSchema: { type: 'object', properties: { mailbox: { type: 'string', description: 'A mailbox key like "smtp:me@example.com".' }, to: { type: 'array', items: { type: 'string' } }, campaign: { type: 'string' }, sent: { type: 'integer' } }, additionalProperties: false },
      annotations: READ,
      run: async (a) => {
        const b = brake();
        const out = { limits: b.limits, usage: await b.usage(a.mailbox ? { mailbox: a.mailbox } : {}), mailboxes: await outreach().mailboxState() };
        if (a.mailbox) { const c = await b.check({ mailbox: a.mailbox, to: a.to || [] }); out.nextSend = { ...c, ...(c.freeAt ? { freeAt: time(c.freeAt) } : {}) }; }
        if (a.campaign) out.campaign = { name: a.campaign, ...(await feedback().campaignHealth(a.campaign, { sent: a.sent || 0 })) };
        return out;
      },
      summarize: (r) => [
        `Used: ${r.usage.day} today${r.usage.hour != null ? `, ${r.usage.hour} this hour` : ''} (account ${r.usage.accountDay} of ${r.limits.accountDaily} a day).`,
        r.nextSend ? (r.nextSend.ok ? `One more send would go now (${r.nextSend.used}/${r.nextSend.cap}).` : `Limit reached (${r.nextSend.why}); a slot frees at ${r.nextSend.freeAt}.`) : '',
        ...Object.entries(r.mailboxes || {}).filter(([, v]) => v?.paused).map(([k, v]) => `Paused ${k}: ${v.paused.why}`),
        r.campaign ? `${r.campaign.name}: ${r.campaign.overThreshold ? `over threshold (${r.campaign.reasons.join('; ')})` : 'healthy'}.` : '',
      ].filter(Boolean).join('\n'),
    },
    {
      name: 'email_pause_mailbox',
      group: GROUP,
      description: 'Pause one sending mailbox (key "provider:account"): sequences stop sending from it until it is resumed.',
      inputSchema: { type: 'object', properties: { mailbox: { type: 'string' }, why: { type: 'string' } }, required: ['mailbox'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => outreach().pauseMailbox(a.mailbox, a.why || 'paused by a person'),
      summarize: () => 'Paused.',
    },
    {
      name: 'email_resume_mailbox',
      group: GROUP,
      description: 'Resume a mailbox that was paused by hand or automatically (a refused sign-in, a block, a spam complaint, too many bounces). Fix the cause first: sends from it start again.',
      inputSchema: { type: 'object', properties: { mailbox: { type: 'string' } }, required: ['mailbox'], additionalProperties: false },
      annotations: { ...WRITE, outward: true },
      run: (a) => outreach().resumeMailbox(a.mailbox),
      summarize: () => 'Resumed.',
    },
  ];
}

export function getTools(opts) { return createEmailTools(opts || {}); }
