
import { createPhoneClient, PhoneError } from './client.js';
import { createVoiceAgentClient } from './voice-client.js';
import { VOICE_PROVIDERS, VOICE_LABEL, AI_CALL_CONSENT_LINE } from './voice-agents.js';
import { normE164, e164Digits, quietHoursVerdict, recipientZone, isOptedOut } from './rules.js';

const GROUP = 'phone';
const str = (v) => String(v ?? '');
const READ = { readOnlyHint: true, openWorldHint: true };
const LOCAL_READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
const OUTWARD = { readOnlyHint: false, destructiveHint: false, openWorldHint: true, outward: true };
const SPEND = { readOnlyHint: false, destructiveHint: false, openWorldHint: true, spends: true };

const PHONE = { type: 'string', description: 'A phone number in international form, e.g. +14155550123.' };
const OUR_NUMBER = { type: 'string', description: 'One of your own numbers (E.164) or its id. Optional when the account has exactly one number.' };
const CONFIRM = { type: 'boolean', description: 'Set only after the user approved this exact action.' };
const LIMIT = { type: 'integer', minimum: 1, maximum: 200 };

const iso = (t) => (Number(t) ? new Date(Number(t)).toISOString() : null);
const more = (n, shown) => (n > shown ? `\n…and ${n - shown} more` : '');

const NO_PHONE = 'No phone account is connected. Pass getTools({ phone: { provider: "twilio", accountSid, authToken } }) or ({ phone: { provider: "telnyx", apiKey } }), or set TWILIO_ACCOUNT_SID with TWILIO_AUTH_TOKEN (or TWILIO_API_KEY_SID with TWILIO_API_KEY_SECRET), or TELNYX_API_KEY. PHONE_WEBHOOK_BASE_URL sets where texts and calls come in.';
const NO_VOICE = `No voice-agent account is connected. Pass getTools({ voice: { provider, apiKey } }) with provider one of ${VOICE_PROVIDERS.join(', ')}, or set VAPI_API_KEY, RETELL_API_KEY or ELEVENLABS_API_KEY (VOICE_AGENT_PROVIDER picks one when several are set; "telnyx" uses TELNYX_API_KEY).`;

/** The carrier connection described by options or the environment, or null when none is configured. */
export function phoneConfigFrom(options = {}, env = {}) {
  const shared = { ...(options.fetch ? { fetch: options.fetch } : {}), ...(options.store ? { store: options.store } : {}), ...(options.account != null ? { account: options.account } : {}) };
  if (options.phone && typeof options.phone === 'object') return { ...shared, ...options.phone };
  const hook = env.PHONE_WEBHOOK_BASE_URL ? { webhookBaseUrl: env.PHONE_WEBHOOK_BASE_URL } : {};
  if (env.TWILIO_ACCOUNT_SID && (env.TWILIO_AUTH_TOKEN || (env.TWILIO_API_KEY_SID && env.TWILIO_API_KEY_SECRET))) {
    return { ...shared, ...hook, provider: 'twilio', accountSid: env.TWILIO_ACCOUNT_SID,
      ...(env.TWILIO_AUTH_TOKEN ? { authToken: env.TWILIO_AUTH_TOKEN } : {}),
      ...(env.TWILIO_API_KEY_SID ? { apiKeySid: env.TWILIO_API_KEY_SID, apiKeySecret: env.TWILIO_API_KEY_SECRET } : {}) };
  }
  if (env.TELNYX_API_KEY) {
    return { ...shared, ...hook, provider: 'telnyx', apiKey: env.TELNYX_API_KEY,
      ...(env.TELNYX_PUBLIC_KEY ? { publicKey: env.TELNYX_PUBLIC_KEY } : {}), ...(env.TELNYX_TEXML_APP_ID ? { texmlAppId: env.TELNYX_TEXML_APP_ID } : {}) };
  }
  return null;
}

/** The voice-agent connection described by options or the environment, or null when none is configured. */
export function voiceConfigFrom(options = {}, env = {}) {
  const shared = { ...(options.fetch ? { fetch: options.fetch } : {}), ...(options.account != null ? { account: options.account } : {}) };
  if (options.voice && typeof options.voice === 'object') return { ...shared, ...options.voice };
  const keys = { vapi: env.VAPI_API_KEY || env.VAPI_KEY, retell: env.RETELL_API_KEY, elevenlabs: env.ELEVENLABS_API_KEY, telnyx: env.TELNYX_API_KEY };
  const want = str(env.VOICE_AGENT_PROVIDER).toLowerCase();
  if (want) return VOICE_PROVIDERS.includes(want) && keys[want] ? { ...shared, provider: want, apiKey: keys[want] } : null;
  const first = ['vapi', 'retell', 'elevenlabs'].find((p) => keys[p]);
  return first ? { ...shared, provider: first, apiKey: keys[first] } : null;
}

const notConnected = (message) => new PhoneError(message, { status: 401, kind: 'not_connected' });

function messageLine(m) {
  const who = m.dir === 'out' ? `→ +${m.peer}` : `← +${m.peer}`;
  return `${iso(m.at)?.slice(0, 16).replace('T', ' ') || ''} ${who}: ${str(m.text || m.described).replace(/\s+/g, ' ').slice(0, 140)}${m.status ? ` [${m.status}]` : ''}`;
}

export function createPhoneTools(options = {}) {
  const env = () => options.env || process.env;
  let phone = options.client || null;
  let voice = options.voiceClient || null;

  function getPhone() {
    if (phone) return phone;
    const cfg = phoneConfigFrom(options, env());
    if (!cfg) throw notConnected(NO_PHONE);
    try { phone = createPhoneClient(cfg); } catch (e) { throw notConnected(`The phone connection is not set up right: ${e.message}`); }
    return phone;
  }
  function tryPhone() { try { return getPhone(); } catch { return null; } }
  function getVoice() {
    if (voice) return voice;
    const cfg = voiceConfigFrom(options, env());
    if (!cfg) throw notConnected(NO_VOICE);
    try { voice = createVoiceAgentClient(cfg); } catch (e) { throw notConnected(`The voice-agent connection is not set up right: ${e.message}`); }
    return voice;
  }
  const ipOf = (ctx) => ctx?.ip || null;

  return [
    {
      name: 'phone_list_numbers',
      group: GROUP,
      description: 'List the phone numbers on the connected carrier account, with what each one does (forwarding, recording, missed-call text-back, call tracking) and whether its texts and calls come to this connection.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: READ,
      run: async () => { const rows = await getPhone().listNumbers(); return { provider: getPhone().provider, count: rows.length, numbers: rows }; },
      summarize: (out) => (out.numbers.length
        ? `${out.count} number${out.count === 1 ? '' : 's'} on ${out.provider}:\n` + out.numbers.slice(0, 30).map((n) => `- ${n.phoneNumber}${n.name ? ` (${n.name})` : ''}: ${n.handling || 'no call handling set'}${n.inbox ? '; texts come here' : ''}`).join('\n') + more(out.count, 30)
        : `No numbers on this ${out.provider} account yet. phone_search_numbers finds one to buy.`),
    },
    {
      name: 'phone_search_numbers',
      group: GROUP,
      description: 'Search numbers available to buy on the connected carrier account, by country, type, area code, digits it contains or region. Use before phone_buy_number.',
      inputSchema: { type: 'object', properties: {
        country: { type: 'string', description: 'Two-letter country code (default US).' },
        type: { type: 'string', enum: ['local', 'toll_free', 'mobile'] },
        areaCode: { type: 'string' }, contains: { type: 'string', description: 'Digits or letters the number should contain.' },
        region: { type: 'string' }, locality: { type: 'string' }, postalCode: { type: 'string' },
        sms: { type: 'boolean' }, mms: { type: 'boolean' }, voice: { type: 'boolean' }, limit: { type: 'integer', minimum: 1, maximum: 50 },
      }, additionalProperties: false },
      annotations: READ,
      run: async (a) => getPhone().searchNumbers(a || {}),
      summarize: (out) => `${out.note}\n` + out.numbers.slice(0, 20).map((n) => `- ${n.phoneNumber}${n.locality || n.region ? ` (${[n.locality, n.region].filter(Boolean).join(', ')})` : ''}`).join('\n') + more(out.numbers.length, 20),
    },
    {
      name: 'phone_buy_number',
      group: GROUP,
      description: 'Buy a phone number on the connected carrier account (the carrier bills it monthly). Its texts and calls are pointed at this connection unless connectInbox is false. Without approval nothing is bought and the reply says what would happen.',
      inputSchema: { type: 'object', properties: {
        phoneNumber: PHONE, name: { type: 'string', description: 'A label for the number.' },
        connectInbox: { type: 'boolean', description: 'Send its texts and calls to this connection (default true when a webhook base URL is set).' },
        addressSid: { type: 'string', description: 'Twilio address id, for countries that need one.' }, bundleSid: { type: 'string', description: 'Twilio regulatory bundle id, for countries that need one.' },
        confirm: CONFIRM,
      }, required: ['phoneNumber'], additionalProperties: false },
      annotations: SPEND,
      gate: (a) => ({ kind: 'spend', summary: `This buys ${str(a?.phoneNumber) || 'a number'} on your carrier account, which bills it every month.` }),
      run: async (a, ctx) => getPhone().buyNumber({ ...a, ip: ipOf(ctx) }),
      summarize: (out) => out.note,
    },
    {
      name: 'phone_configure_number',
      group: GROUP,
      description: 'Set what one of your numbers does: forward calls (to a phone, a sip: address or a voice agent), record calls, text back missed callers, tag its calls with the ad campaign it is printed in (call tracking), rename it, or route its texts here.',
      inputSchema: { type: 'object', properties: {
        number: { type: 'string', description: 'One of your own numbers (E.164) or its id.' },
        forwardTo: { type: 'string', description: 'Where calls ring: a phone number, a sip: address, or "" to stop forwarding.' },
        record: { type: 'boolean' },
        missedCallText: { type: 'string', description: 'The text a missed caller gets back; "" turns it off.' },
        tracking: { type: 'object', description: 'Tag the number\'s calls with an ad campaign (omit to keep what is set).', properties: {
          campaign: { type: 'string', description: 'The ad campaign this number appears in.' }, platform: { type: 'string' }, campaignId: { type: 'string' },
          callValue: { type: 'number', description: 'What one answered call is worth to the business, for the tracking report.' },
        }, required: ['campaign'], additionalProperties: false },
        stopTracking: { type: 'boolean', description: 'true removes call tracking from the number.' },
        name: { type: 'string' },
        connectInbox: { type: 'boolean', description: 'true routes its texts to this connection; false stops that.' },
        connectVoice: { type: 'boolean', description: 'true routes its calls to this connection.' },
        replaceExisting: { type: 'boolean', description: 'true takes over texts or calls another app currently receives for this number.' },
      }, required: ['number'], additionalProperties: false },
      annotations: WRITE,
      run: async (a) => { const { stopTracking, ...rest } = a || {}; return getPhone().configureNumber({ ...rest, ...(stopTracking ? { tracking: null } : {}) }); },
      summarize: (out) => out.note,
    },
    {
      name: 'phone_release_number',
      group: GROUP,
      description: 'Release one of your numbers back to the carrier: it stops receiving texts and calls and usually cannot be got back. Without approval nothing is released.',
      inputSchema: { type: 'object', properties: { number: { type: 'string', description: 'One of your own numbers (E.164) or its id.' }, confirm: CONFIRM }, required: ['number'], additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
      gate: (a) => ({ kind: 'delete', summary: `This releases ${str(a?.number) || 'the number'} back to the carrier; it stops receiving texts and calls and usually cannot be got back.` }),
      run: async (a) => getPhone().releaseNumber(a || {}),
      summarize: (out) => out.note,
    },
    {
      name: 'phone_lookup_number',
      group: GROUP,
      description: 'Look a phone number up with the carrier: valid or not, country, carrier, line type (mobile, landline, VoIP) and whether it can receive texts. The carrier bills each lookup to your account.',
      inputSchema: { type: 'object', properties: { number: PHONE }, required: ['number'], additionalProperties: false },
      annotations: SPEND,
      gate: (a) => ({ kind: 'spend', summary: `Your carrier bills a number lookup for ${str(a?.number) || 'this number'} to your account.` }),
      run: async (a) => {
        const n = normE164(a?.number);
        if (!n) throw new PhoneError(`"${str(a?.number).slice(0, 40)}" is not a phone number. Use the international form, e.g. +14155550123.`);
        return getPhone().ops.lookup(n);
      },
      summarize: (r) => `${r.phoneNumber}: ${r.valid === false ? 'not valid' : `${r.lineType || 'unknown line type'}${r.carrier ? ` on ${r.carrier}` : ''}${r.country ? `, ${r.country}` : ''}`}; ${r.textable === true ? 'can receive texts' : r.textable === false ? 'cannot receive texts' : 'text capability unknown'}.`,
    },

    {
      name: 'send_sms',
      group: GROUP,
      core: true,
      description: 'Send a text (SMS, or MMS with up to 10 public https image links) from one of your numbers to up to 100 people, now or scheduled with sendAt. channel "rcs" sends RCS with SMS fallback through a Twilio Messaging Service. The connection\'s opt-out list and quiet hours apply per recipient; a skipped recipient is reported, not sent.',
      inputSchema: { type: 'object', properties: {
        to: { type: 'array', items: { type: 'string' }, description: 'Recipient numbers in international form.' },
        text: { type: 'string', description: 'The message, up to 1,600 characters.' },
        from: OUR_NUMBER,
        mediaUrls: { type: 'array', items: { type: 'string' }, description: 'Public https links to attach (MMS).' },
        sendAt: { type: 'string', description: 'ISO date-time to send later (Twilio needs messagingServiceSid for this).' },
        recipientTimezone: { type: 'string', description: 'IANA zone for quiet hours when the number does not tell it, e.g. Australia/Sydney.' },
        channel: { type: 'string', enum: ['sms', 'rcs', 'whatsapp_sandbox'] },
        messagingServiceSid: { type: 'string', description: 'Twilio Messaging Service (MG…), for scheduling or RCS.' },
      }, required: ['to'], additionalProperties: false },
      annotations: OUTWARD,
      run: async (a, ctx) => getPhone().sendSms({ ...a, via: 'agent', ip: ipOf(ctx) }),
      summarize: (out) => `Sent ${out.sent}, not sent ${out.notSent}${out.sendAt ? ` (scheduled for ${out.sendAt})` : ''} from ${out.from}.` +
        (out.results.some((r) => !r.sent) ? '\n' + out.results.filter((r) => !r.sent).slice(0, 20).map((r) => `- ${r.to}: ${r.note || r.reason}`).join('\n') : ''),
    },
    {
      name: 'phone_list_messages',
      group: GROUP,
      core: true,
      description: 'Read the texts sent and received through this connection, newest last; filter by one of your numbers and by the other person\'s number to read one conversation.',
      inputSchema: { type: 'object', properties: { number: { type: 'string', description: 'One of your numbers (E.164).' }, with: { type: 'string', description: 'The other person\'s number (E.164).' }, limit: LIMIT }, additionalProperties: false },
      annotations: LOCAL_READ,
      run: async (a = {}) => {
        const p = getPhone();
        const acct = a.number ? e164Digits(a.number) : '', peer = a.with ? e164Digits(a.with) : '';
        if (a.number && !acct) throw new PhoneError(`"${str(a.number).slice(0, 40)}" is not a phone number.`);
        if (a.with && !peer) throw new PhoneError(`"${str(a.with).slice(0, 40)}" is not a phone number.`);
        const rows = await p.store.listMessages({ acct, peer, limit: Math.min(Math.max(parseInt(a.limit, 10) || 50, 1), 200) });
        return { count: rows.length, messages: rows.map((m) => ({ ...m, sentAt: iso(m.at) })) };
      },
      summarize: (out) => (out.count ? out.messages.slice(-40).map(messageLine).join('\n') : 'No messages kept by this connection yet.'),
    },

    {
      name: 'place_phone_call',
      group: GROUP,
      description: 'Place a call from one of your numbers. Either bridgeTo (your own phone rings first; when you answer, `to` is dialled) or agent (a voice agent\'s sip: address, or on Twilio a wss:// stream, talks to `to`).',
      inputSchema: { type: 'object', properties: {
        to: PHONE, from: OUR_NUMBER,
        bridgeTo: { type: 'string', description: 'Your own phone, which rings first.' },
        agent: { type: 'string', description: 'A voice agent\'s sip: address (or wss:// stream on Twilio) that places the call instead.' },
        record: { type: 'boolean' }, timeLimit: { type: 'integer', minimum: 1, description: 'Longest the call may last, in seconds.' },
      }, required: ['to'], additionalProperties: false },
      annotations: OUTWARD,
      run: async (a, ctx) => getPhone().placeCall({ ...a, ip: ipOf(ctx) }),
      summarize: (out) => out.note,
    },
    {
      name: 'phone_list_calls',
      group: GROUP,
      description: 'List recent calls on the carrier account, joined with what this connection knows about each (missed, texted back, recording, call-tracking campaign).',
      inputSchema: { type: 'object', properties: {
        number: { type: 'string', description: 'Only calls to this number of yours.' }, from: { type: 'string', description: 'Only calls from this number.' },
        status: { type: 'string', description: 'e.g. completed, no-answer, busy.' }, since: { type: 'string', description: 'ISO date.' }, limit: LIMIT,
      }, additionalProperties: false },
      annotations: READ,
      run: async (a) => getPhone().listCalls(a || {}),
      summarize: (out) => (out.count
        ? out.calls.slice(0, 30).map((c) => `- ${c.startedAt || ''} ${c.from || '?'} → ${c.to || '?'} ${c.status || ''}${c.duration ? ` ${c.duration}s` : ''}${c.missed ? ' (missed)' : ''}${c.tracking?.campaign ? ` [${c.tracking.campaign}]` : ''}`).join('\n') + more(out.count, 30)
        : 'No calls.') + (out.note ? `\n${out.note}` : ''),
    },
    {
      name: 'phone_call_tracking_report',
      group: GROUP,
      description: 'Calls per ad campaign from the tracking numbers: calls, answered, missed, minutes, distinct callers and value. Tag a number with phone_configure_number tracking first.',
      inputSchema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 365 }, since: { type: 'string', description: 'ISO date; overrides days.' } }, additionalProperties: false },
      annotations: LOCAL_READ,
      run: async (a = {}) => { const rows = await getPhone().callTrackingReport(a); return { count: rows.length, campaigns: rows }; },
      summarize: (out) => (out.count ? out.campaigns.map((r) => `- ${r.campaign}: ${r.calls} calls, ${r.answered} answered, ${r.missed} missed, ${r.minutes} min, ${r.uniqueCallers} callers${r.value != null ? `, value ${r.value}` : ''}`).join('\n') : 'No tracked calls in that period.'),
    },

    {
      name: 'phone_get_compliance',
      group: GROUP,
      description: 'Show this connection\'s compliance switches: quiet hours (and the sending hours), the opt-out list, and the consent check. All are off unless turned on.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: LOCAL_READ,
      run: async () => getPhone().getCompliance(),
    },
    {
      name: 'phone_set_compliance',
      group: GROUP,
      description: 'Turn compliance switches on or off: quietHours (texts only between quietStart and quietEnd in the recipient\'s own time), optOutList (skip numbers that texted STOP), consentCheck (note recipients with no consent record).',
      inputSchema: { type: 'object', properties: {
        quietHours: { type: 'boolean' }, quietStart: { type: 'integer', minimum: 0, maximum: 24 }, quietEnd: { type: 'integer', minimum: 0, maximum: 24 },
        optOutList: { type: 'boolean' }, consentCheck: { type: 'boolean' },
      }, additionalProperties: false },
      annotations: { ...WRITE, openWorldHint: false },
      run: async (a) => getPhone().setCompliance(a || {}),
    },
    {
      name: 'phone_check_quiet_hours',
      group: GROUP,
      description: 'Check whether now (or a given time) is inside sending hours for a recipient, in their own local time worked out from the number. Uses the connection\'s sending hours when one is connected, and also says whether the number is on the opt-out list.',
      inputSchema: { type: 'object', properties: {
        to: PHONE, at: { type: 'string', description: 'ISO date-time to check instead of now.' },
        recipientTimezone: { type: 'string', description: 'IANA zone when the number does not tell it.' },
        start: { type: 'integer', minimum: 0, maximum: 24, description: 'Sending hours start (default: the connection\'s, else 8).' },
        end: { type: 'integer', minimum: 0, maximum: 24, description: 'Sending hours end (default: the connection\'s, else 20).' },
      }, required: ['to'], additionalProperties: false },
      annotations: LOCAL_READ,
      run: async (a = {}) => {
        const to = normE164(a.to);
        if (!to) throw new PhoneError(`"${str(a.to).slice(0, 40)}" is not a phone number. Use the international form, e.g. +14155550123.`);
        const now = a.at ? Date.parse(str(a.at)) : Date.now();
        if (!Number.isFinite(now)) throw new PhoneError(`at "${str(a.at).slice(0, 40)}" is not a date.`);
        const p = tryPhone();
        const c = p ? await p.getCompliance() : null;
        const start = a.start ?? c?.quietStart ?? 8, end = a.end ?? c?.quietEnd ?? 20;
        if (!(start < end)) throw new PhoneError('start must be earlier than end (the hours sending is allowed, e.g. 8 and 20).');
        const v = quietHoursVerdict({ to, now, start, end, zone: a.recipientTimezone || '' });
        const optedOut = p ? isOptedOut(await p.store.getConsentMap(), to) : null;
        return { to, insideSendingHours: v.ok, sendingHours: { start, end }, zone: v.zone || recipientZone(to, a.recipientTimezone || ''), local: v.local || null,
          ...(v.nextAllowedAt ? { nextAllowedAt: v.nextAllowedAt } : {}), ...(v.note ? { note: v.note } : {}),
          quietHoursSwitch: c ? c.quietHours : null, optedOut };
      },
      summarize: (r) => `${r.to}: ${r.insideSendingHours ? 'inside' : 'outside'} sending hours ${r.sendingHours.start}:00–${r.sendingHours.end}:00${r.local ? ` (local ${r.local}, ${r.zone})` : ''}.` +
        (r.nextAllowedAt ? ` Next allowed ${r.nextAllowedAt}.` : '') + (r.optedOut ? ' This number is on the opt-out list.' : '') + (r.quietHoursSwitch === false ? ' Quiet hours are off for this connection, so sends are not held.' : '') + (r.note && r.insideSendingHours ? ` ${r.note}` : ''),
    },
    {
      name: 'phone_list_consent',
      group: GROUP,
      description: 'List consent records and opt-outs (numbers that texted STOP or were added by hand), newest first. optedOutOnly lists just the opt-outs.',
      inputSchema: { type: 'object', properties: { optedOutOnly: { type: 'boolean' } }, additionalProperties: false },
      annotations: LOCAL_READ,
      run: async (a = {}) => { const rows = await getPhone().listConsent({ optedOutOnly: a.optedOutOnly === true }); return { count: rows.length, rows }; },
      summarize: (out) => (out.count ? out.rows.slice(0, 50).map((r) => `- ${r.phone}: ${r.optedOut ? `opted out ${str(r.optedOutAt).slice(0, 10)}` : 'not opted out'}${r.consent ? `; consent from ${r.consent.source}` : ''}`).join('\n') + more(out.count, 50) : 'No consent records or opt-outs.'),
    },
    {
      name: 'phone_set_opt_out',
      group: GROUP,
      description: 'Put a number on the opt-out list (optedOut true) or take it off (false) by hand, e.g. when someone asks by email to stop texts.',
      inputSchema: { type: 'object', properties: { phone: PHONE, optedOut: { type: 'boolean' } }, required: ['phone', 'optedOut'], additionalProperties: false },
      annotations: { ...WRITE, openWorldHint: false },
      run: async (a) => getPhone().setOptOut(a.phone, a.optedOut !== false),
    },
    {
      name: 'phone_record_consent',
      group: GROUP,
      description: 'Record that a person agreed to get texts or calls: where they gave it (a form URL, a checkout checkbox, "texted JOIN"), when, and the wording they saw.',
      inputSchema: { type: 'object', properties: {
        phone: PHONE, source: { type: 'string' }, consentedAt: { type: 'string', description: 'ISO date (default now).' }, wording: { type: 'string' },
        marketing: { type: 'boolean', description: 'Consent covers marketing messages (default true).' }, aiVoice: { type: 'boolean', description: 'Consent covers calls with an AI voice.' },
      }, required: ['phone', 'source'], additionalProperties: false },
      annotations: { ...WRITE, openWorldHint: false },
      run: async (a) => getPhone().recordConsent(a || {}),
    },
    {
      name: 'phone_registration_status',
      group: GROUP,
      description: 'Show the US texting registrations on the carrier account: A2P 10DLC brands and campaigns (and their errors) and toll-free verifications. Use when texts to US numbers are being blocked.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: READ,
      run: async () => getPhone().registrations(),
      summarize: (r) => [
        `Brands: ${(r.brands || []).map((b) => `${b.name || b.id} ${b.status}`).join('; ') || 'none'}`,
        `Campaigns: ${(r.campaigns || []).map((k) => `${k.id} ${k.status}${k.useCase ? ` (${k.useCase})` : ''}`).join('; ') || 'none'}`,
        `Toll-free verifications: ${(r.tollFree || []).map((v) => `${v.id} ${v.status}`).join('; ') || 'none'}`,
      ].join('\n'),
    },

    {
      name: 'voice_list_agents',
      group: GROUP,
      description: 'List the AI voice agents on the connected voice-agent account.',
      inputSchema: { type: 'object', properties: { limit: LIMIT }, additionalProperties: false },
      annotations: READ,
      run: async (a = {}) => { const v = getVoice(); const rows = await v.listAgents({ limit: a.limit }); return { provider: v.provider, count: rows.length, agents: rows }; },
      summarize: (out) => (out.count ? out.agents.map((x) => `- ${x.name || '(unnamed)'} (${x.id})`).join('\n') : `No voice agents on ${VOICE_LABEL[out.provider] || out.provider} yet.`),
    },
    {
      name: 'voice_create_agent',
      group: GROUP,
      description: 'Create an AI voice agent that answers or makes calls: its instructions (prompt), first line, voice, language, voicemail line, what a successful call looks like, and the facts to pull out of each call. Write the prompt only from real business facts.',
      inputSchema: { type: 'object', properties: {
        name: { type: 'string' }, prompt: { type: 'string', description: 'The instructions the agent follows on every call.' },
        firstMessage: { type: 'string' }, endCallMessage: { type: 'string' }, voicemailMessage: { type: 'string' },
        voiceId: { type: 'string' }, language: { type: 'string', description: 'e.g. en, en-US, de.' },
        maxDurationSeconds: { type: 'integer', minimum: 10 }, record: { type: 'boolean' }, successCriteria: { type: 'string' },
        outcomeFields: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, type: { type: 'string', enum: ['string', 'number', 'boolean', 'enum'] }, description: { type: 'string' }, options: { type: 'array', items: { type: 'string' } } }, required: ['name'], additionalProperties: false } },
        webhookUrl: { type: 'string', description: 'Where the platform posts each finished call.' }, webhookSecret: { type: 'string' },
      }, required: ['prompt'], additionalProperties: false },
      annotations: WRITE,
      run: async (a = {}) => {
        const { webhookUrl, webhookSecret, ...spec } = a;
        return getVoice().createAgent(spec, webhookUrl ? { url: webhookUrl, secret: webhookSecret || '' } : undefined);
      },
      summarize: (x) => `Created voice agent ${x.name || ''} (${x.id}).`,
    },
    {
      name: 'voice_place_call',
      group: GROUP,
      description: `Have a voice agent call one person now (or at scheduledAt). Retell and Telnyx call from a number (from); Vapi and ElevenLabs use the platform's number id (numberId). ${AI_CALL_CONSENT_LINE}`,
      inputSchema: { type: 'object', properties: {
        agentId: { type: 'string' }, to: PHONE, from: { type: 'string', description: 'Your number the call comes from (Retell, Telnyx).' },
        numberId: { type: 'string', description: 'The platform\'s id of your number (Vapi, ElevenLabs).' },
        name: { type: 'string', description: 'The person\'s name.' }, variables: { type: 'object', description: 'Values the agent\'s prompt can use, e.g. {"first_name":"Sam"}.' },
        scheduledAt: { type: 'string', description: 'ISO date-time (Vapi).' },
      }, required: ['agentId', 'to'], additionalProperties: false },
      annotations: OUTWARD,
      run: async (a, ctx) => getVoice().placeCall({ ...a, ip: ipOf(ctx) }),
      summarize: (r) => `Call ${r.callId} ${r.status || 'placed'}.`,
    },
    {
      name: 'voice_batch_calls',
      group: GROUP,
      description: `Have a voice agent call a list of people (up to 1,000) as one batch. ${AI_CALL_CONSENT_LINE}`,
      inputSchema: { type: 'object', properties: {
        agentId: { type: 'string' },
        recipients: { type: 'array', items: { type: 'object', properties: { to: { type: 'string' }, name: { type: 'string' }, variables: { type: 'object' } }, required: ['to'], additionalProperties: false } },
        from: { type: 'string' }, numberId: { type: 'string' }, name: { type: 'string', description: 'A name for the batch.' }, scheduledAt: { type: 'string' },
      }, required: ['agentId', 'recipients'], additionalProperties: false },
      annotations: OUTWARD,
      run: async (a, ctx) => getVoice().batchCalls({ ...a, ip: ipOf(ctx) }),
      summarize: (r) => `Batch ${r.batchId} ${r.status || 'scheduled'}: ${r.count} calls${r.skipped?.length ? `, ${r.skipped.length} numbers skipped` : ''}.`,
    },
    {
      name: 'voice_list_calls',
      group: GROUP,
      description: 'List recent voice-agent calls with their status, duration, summary and outcome; filter by agent.',
      inputSchema: { type: 'object', properties: { agentId: { type: 'string' }, since: { type: 'string', description: 'ISO date.' }, limit: LIMIT }, additionalProperties: false },
      annotations: READ,
      run: async (a = {}) => { const rows = await getVoice().listCalls(a); return { count: rows.length, calls: rows }; },
      summarize: (out) => (out.count ? out.calls.slice(0, 30).map((c) => `- ${c.id} ${c.direction || ''} ${c.to || c.from || ''} ${c.status || ''}${c.durationSec != null ? ` ${c.durationSec}s` : ''}${c.summary ? `: ${str(c.summary).slice(0, 140)}` : ''}`).join('\n') + more(out.count, 30) : 'No voice-agent calls.'),
    },
    {
      name: 'voice_get_call',
      group: GROUP,
      description: 'Read one voice-agent call back: transcript, summary, extracted outcome, whether it succeeded, and whether there is a recording.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
      annotations: READ,
      run: async (a) => getVoice().getCall(a.id),
      summarize: (c) => [`Call ${c.id} ${c.status || ''}${c.durationSec != null ? `, ${c.durationSec}s` : ''}${c.successful === true ? ', successful' : c.successful === false ? ', not successful' : ''}.`,
        c.summary ? `Summary: ${c.summary}` : '', c.outcome ? `Outcome: ${JSON.stringify(c.outcome).slice(0, 600)}` : '',
        (c.transcript || []).slice(0, 40).map((t) => `${t.role}: ${t.text}`).join('\n')].filter(Boolean).join('\n'),
    },
  ];
}
