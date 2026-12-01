
const str = (v) => (v == null ? '' : String(v));

export const RCS_CONSOLE_URL = 'https://console.twilio.com';
export const RCS_CONSOLE_PATH = 'Communications > Numbers & senders > Overview > RCS > Create RCS Sender';
export const WA_SANDBOX_CONSOLE_PATH = 'Messaging > Try it out > Send a WhatsApp message (Sandbox settings, in the legacy Console)';
export const WA_SANDBOX_NUMBER = '+14155238886';

/** Where Twilio lets an RCS sender register today (Twilio's RCS onboarding guide: "Countries available for registration"). */
export const RCS_REGISTRATION_COUNTRIES = Object.freeze(['AT', 'BE', 'CZ', 'DK', 'FI', 'FR', 'DE', 'IE', 'IT', 'MX', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SE', 'GB', 'US']);

/** The sender profile Twilio's Console requires, field by field (Twilio's RCS onboarding guide: Public details). */
export const RCS_PROFILE_SPEC = Object.freeze({
  displayName: 'unique per sender; carriers refuse two senders with the same name and logo',
  description: 'plain text, no HTML, JSON or escaped characters',
  logo: 'JPEG or PNG, 224 x 224 px, at most 50 kB, at a public URL',
  banner: 'JPEG or PNG, 1440 x 448 px, at most 200 kB, at a public URL (Android)',
  accentColor: 'hex colour with at least 4.5:1 contrast against white (Android)',
  contact: 'at least one phone number (E.164) or email',
  privacyPolicyUrl: 'public URL, in the country\'s language where required',
  termsUrl: 'public URL, in the country\'s language where required',
});

/** Split a Twilio address into its channel and the bare address: `rcs:+1555…`, `whatsapp:+1555…`, `+1555…`. */
export function splitChannel(addr) {
  const s = str(addr).trim();
  const m = /^(rcs|whatsapp|messenger):(.*)$/i.exec(s);
  if (!m) return { channel: 'sms', address: s };
  return { channel: m[1].toLowerCase(), address: m[2].trim() };
}

/** Which channel a Twilio message actually travelled on, from its read-back (Twilio's RCS sending guide). */
export function deliveredChannel(message = {}) {
  const from = str(message.from), to = str(message.to);
  if (/^whatsapp:/i.test(from) || /^whatsapp:/i.test(to)) return 'whatsapp';
  if (/^rcs:/i.test(from) || /^rcs:/i.test(to)) return 'rcs';
  if (/^MG[0-9a-f]{32}$/i.test(from) || !from) return 'pending';
  return Number(message.media) > 0 ? 'mms' : 'sms';
}

/** WCAG relative-luminance contrast of a #rrggbb colour against white. */
export function contrastAgainstWhite(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(str(hex).trim());
  if (!m) return null;
  const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const n = parseInt(m[1], 16);
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return Math.round((1.05 / (L + 0.05)) * 100) / 100;
}

/**
 * What is still missing or wrong for a sender profile, against Twilio's RCS onboarding guide. `p` carries what we know (from the brand and
 * from anything the caller measured): { displayName, description, logo:{width,height,bytes,type}, banner:{…},
 * accentColor, phone, email, privacyPolicyUrl, termsUrl }. Returns [{field, problem}] — empty means ready to paste.
 */
export function rcsProfileProblems(p = {}) {
  const out = [];
  const need = (field, problem) => out.push({ field, problem });
  if (!str(p.displayName).trim()) need('displayName', 'missing');
  else if (str(p.displayName).length > 100) need('displayName', 'longer than 100 characters');
  const d = str(p.description).trim();
  if (!d) need('description', 'missing');
  else if (/<[a-z/!]|[{}\\]|&[a-z]+;/i.test(d)) need('description', 'contains HTML, JSON or escaped characters');
  const img = (field, w, h, maxKb) => {
    const x = p[field];
    if (!x || !x.url) return need(field, 'missing');
    if (!/^https:\/\//i.test(str(x.url))) need(field, 'not a public https URL');
    if (x.type && !/^image\/(png|jpe?g)$/i.test(str(x.type))) need(field, `is ${x.type}; Twilio takes JPEG or PNG`);
    if (x.width && x.height && (Number(x.width) !== w || Number(x.height) !== h)) need(field, `is ${x.width} x ${x.height}; Twilio wants ${w} x ${h}`);
    if (x.bytes && Number(x.bytes) > maxKb * 1024) need(field, `is ${Math.ceil(Number(x.bytes) / 1024)} kB; the limit is ${maxKb} kB`);
  };
  img('logo', 224, 224, 50);
  img('banner', 1440, 448, 200);
  const c = contrastAgainstWhite(p.accentColor);
  if (c == null) need('accentColor', p.accentColor ? 'not a #rrggbb colour' : 'missing');
  else if (c < 4.5) need('accentColor', `contrast against white is ${c}:1; Twilio wants at least 4.5:1`);
  if (!str(p.phone).trim() && !str(p.email).trim()) need('contact', 'needs a phone number or an email');
  for (const f of ['privacyPolicyUrl', 'termsUrl']) { if (!/^https?:\/\/\S+\.\S+/i.test(str(p[f]))) need(f, p[f] ? 'not a URL' : 'missing'); }
  return out;
}

/**
 * The RCS senders a Twilio account has, read from each Messaging Service's channel senders (Twilio's channel senders API).
 * `services` = [{ sid, friendlyName, senders:[{ sid, sender, sender_type, country_code }] }].
 */
export function rcsSendersFrom(services = []) {
  const out = [];
  for (const s of Array.isArray(services) ? services : []) {
    for (const x of Array.isArray(s?.senders) ? s.senders : []) {
      const isRcs = /^rcs$/i.test(str(x.sender_type)) || /^rcs:/i.test(str(x.sender));
      if (!isRcs) continue;
      out.push({ messagingServiceSid: str(s.sid), messagingServiceName: str(s.friendlyName), senderId: str(x.sender).replace(/^rcs:/i, ''), channelSenderSid: str(x.sid), country: str(x.country_code) || null });
    }
  }
  return out;
}

/**
 * Pick the Messaging Service an RCS send goes through: an explicit MG wins, then the saved default if it still holds
 * an RCS sender, then the only one there is. Returns { serviceSid } or { problem }.
 */
export function pickRcsService({ explicit = '', saved = '', senders = [] } = {}) {
  const e = str(explicit).trim();
  if (e) {
    if (!/^MG[0-9a-f]{32}$/i.test(e)) return { problem: 'messagingServiceSid starts with MG (Twilio Console > Messaging > Services).' };
    return { serviceSid: e };
  }
  const svcs = [...new Set(senders.map((s) => s.messagingServiceSid))];
  if (saved && svcs.includes(saved)) return { serviceSid: saved };
  if (svcs.length === 1) return { serviceSid: svcs[0] };
  if (!svcs.length) return { problem: 'This Twilio account has no RCS sender in any Messaging Service yet. rcsSetupSteps() lists the steps; until a carrier approves the sender, a plain SMS send reaches the same people.' };
  return { problem: `Several Messaging Services hold an RCS sender (${svcs.join(', ')}). Pass messagingServiceSid, or save a default one.` };
}

/** The send parameters Twilio wants for an RCS attempt (Twilio's RCS sending guide). fallback=false puts `rcs:` on To. */
export function rcsSendForm({ to, serviceSid, fallback = true, contentSid = '', contentVariables = null }) {
  const form = { To: fallback ? str(to) : `rcs:${str(to).replace(/^rcs:/i, '')}`, MessagingServiceSid: serviceSid };
  if (contentSid) {
    if (!/^HX[0-9a-f]{32}$/i.test(str(contentSid))) return { problem: 'contentSid is a Twilio Content Template id and starts with HX.' };
    form.ContentSid = contentSid;
    if (contentVariables && typeof contentVariables === 'object') form.ContentVariables = JSON.stringify(contentVariables);
    else if (typeof contentVariables === 'string' && contentVariables.trim()) { try { JSON.parse(contentVariables); form.ContentVariables = contentVariables; } catch { return { problem: 'contentVariables must be JSON, e.g. {"1":"Sam"}.' }; } }
  }
  return { form };
}

/** Twilio errors on these two channels, in words (codes from twilio.com/docs/api/errors). */
export function richChannelErrorText(code, fallback = '') {
  switch (Number(code)) {
    case 63015: return 'That number has not joined this WhatsApp Sandbox (or its 3-day join ran out). The person sends "join <your code>" to +1 415 523 8886 first; the code is on the Sandbox page of the Twilio Console.';
    case 63016: return 'WhatsApp allows a free-form message only within 24 hours of the person\'s last message. Ask them to message the Sandbox first.';
    case 63018: return 'The WhatsApp Sandbox sends one message every three seconds. Wait a moment and send again.';
    case 63007: return 'This Twilio account has not switched on the WhatsApp Sandbox (or has no such WhatsApp sender). Open the Sandbox once in the Twilio Console (Messaging > Try it out > Send a WhatsApp message) to activate it, then send again.';
    case 21703: return 'The Messaging Service has no sender that can reach this number.';
    default: return str(fallback);
  }
}

/** The ordered setup steps, each with whether it is already done, for one Twilio account's RCS state. */
export function rcsSetupSteps({ hasMessagingService = false, senders = [], hookUrl = '' } = {}) {
  const live = senders.length > 0;
  return [
    { step: 'Have a paid Twilio account and a Messaging Service with an SMS number in its sender pool (the SMS fallback).', done: hasMessagingService },
    { step: `Create the RCS sender in the Twilio Console (${RCS_CONSOLE_PATH}): display name, description, 224x224 logo, 1440x448 banner, accent colour, contact, privacy and terms links. ${RCS_CONSOLE_URL}`, done: live },
    { step: 'Add test devices on the sender and send test messages while carriers review it; each tester accepts "Make me a tester" on the phone.', done: live },
    { step: 'Fill in the compliance registration (Google for every country, plus the US registration for US recipients) and submit; carriers take four to six weeks.', done: live },
    { step: 'Once a carrier approves, add the sender to the Messaging Service (sender Configuration tab or the service\'s Sender Pool).', done: live },
    { step: hookUrl ? `On the sender's Configuration tab set the incoming webhook to ${hookUrl} (POST) so replies reach your inbound handler.` : 'Set the sender\'s incoming webhook so replies reach your inbound handler.', done: false },
  ];
}

/** Width, height and type of a PNG or JPEG from its bytes (the header only; nothing is decoded). null otherwise. */
export function imageMeta(buf) {
  const b = Buffer.isBuffer(buf) ? buf : null;
  if (!b || b.length < 24) return null;
  if (b.readUInt32BE(0) === 0x89504e47 && b.toString('ascii', 12, 16) === 'IHDR') return { type: 'image/png', width: b.readUInt32BE(16), height: b.readUInt32BE(20), bytes: b.length };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: 'image/jpeg', width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5), bytes: b.length };
      i += 2 + len;
    }
    return { type: 'image/jpeg', width: 0, height: 0, bytes: b.length };
  }
  return { type: 'other', width: 0, height: 0, bytes: b.length };
}

export const WA_SANDBOX_ACCOUNT = 'wasandbox-14155238886';
export function richAccountKey(channel, address) {
  if (channel === 'whatsapp') return WA_SANDBOX_ACCOUNT;
  if (channel === 'rcs') { const id = str(address).replace(/^rcs:/i, '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60); return id ? `rcs-${id}` : ''; }
  return '';
}
export function richAccountOf(acct) {
  const a = str(acct);
  if (a === WA_SANDBOX_ACCOUNT) return { channel: 'whatsapp_sandbox', label: 'WhatsApp Sandbox (+1 415 523 8886)' };
  if (a.startsWith('rcs-')) return { channel: 'rcs', senderId: a.slice(4), label: `RCS (${a.slice(4)})` };
  return null;
}
