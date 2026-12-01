import { str, fail } from './util.js';
import { parseAddressList } from './address.js';

/** The sending kinds this package knows. `reads`: whether it can also notice replies and bounces in the mailbox. */
export const EMAIL_PROVIDERS = Object.freeze({
  gmail: Object.freeze({ id: 'gmail', label: 'Gmail', reads: false }),
  outlook: Object.freeze({ id: 'outlook', label: 'Outlook', reads: true }),
  smtp: Object.freeze({ id: 'smtp', label: 'Mailbox', reads: true }),
  sendgrid: Object.freeze({ id: 'sendgrid', label: 'SendGrid', reads: false }),
  resend: Object.freeze({ id: 'resend', label: 'Resend', reads: false }),
  postmark: Object.freeze({ id: 'postmark', label: 'Postmark', reads: false }),
  mailgun: Object.freeze({ id: 'mailgun', label: 'Mailgun', reads: false }),
  ses: Object.freeze({ id: 'ses', label: 'Amazon SES', reads: false }),
});
export const isEmailProvider = (p) => Object.prototype.hasOwnProperty.call(EMAIL_PROVIDERS, str(p));

export const EMAIL_LIMITS = Object.freeze({
  recipientsPerMessage: Object.freeze({ gmail: 500, outlook: 500, smtp: 100, sendgrid: 1000, mailgun: 1000, resend: 50, postmark: 50, ses: 50 }),
  subjectChars: Object.freeze({ gmail: 998, outlook: 255, smtp: 998, sendgrid: 998, mailgun: 998, resend: 998, postmark: 998, ses: 998 }),
  gmailRawBytes: 36_700_160,
  attachmentsTotalBytes: 25 * 1024 * 1024,
  outlookInlineAttachmentBytes: 3 * 1024 * 1024,
  outlookUploadChunkBytes: 3 * 1024 * 1024,
  attachmentsPerMessage: 10,
  bodyChars: 100_000,
  dailyCapDefault: 50,
  dailyCapCeiling: 400,
  dailyCapCeilingOwnServer: 2000,
  sequenceDailyMax: 2000,
  accountDailyMax: 2000,
  sendsPerRun: 20,
  sendGapMs: 2500,
  leadsPerBrand: 5000,
  leadsPerCall: 500,
  sequencesPerBrand: 50,
  stepsPerSequence: 10,
  waitDaysMax: 90,
});
/** The most a mailbox's daily ceiling may be set to: higher on its own server details than on a shared OAuth app. */
export const mailboxCapMax = (provider) => (str(provider) === 'smtp' ? EMAIL_LIMITS.dailyCapCeilingOwnServer : EMAIL_LIMITS.dailyCapCeiling);
/** A claim written before a send and never resolved is "we cannot tell" after this long. It is never re-sent on its own. */
export const EMAIL_CLAIM_STALE_MS = 10 * 60_000;

/** Everything about a send that can be refused before a provider is touched. Never trims, never truncates. */
export function checkMessage({ provider, to, cc, bcc, subject, body, attachments } = {}) {
  if (!isEmailProvider(provider)) return fail(`The sender must be one of: ${Object.keys(EMAIL_PROVIDERS).join(', ')}.`);
  const T = parseAddressList(to, 'to'); if (!T.ok) return T;
  const C = parseAddressList(cc, 'cc'); if (!C.ok) return C;
  const B = parseAddressList(bcc, 'bcc'); if (!B.ok) return B;
  if (!T.list.length) return fail('An email needs at least one address in `to`. Nothing was sent.');
  const total = T.list.length + C.list.length + B.list.length;
  const maxR = EMAIL_LIMITS.recipientsPerMessage[provider];
  if (total > maxR) return fail(`${EMAIL_PROVIDERS[provider].label} takes at most ${maxR} recipients on one message (to, cc and bcc together); this one has ${total}. Nothing was sent.`);
  const subj = str(subject);
  if (!subj.trim()) return fail('An email needs a subject. Nothing was sent.');
  if (/[\r\n\0]/.test(subj)) return fail('The subject cannot contain a line break. Nothing was sent.');
  const maxS = EMAIL_LIMITS.subjectChars[provider];
  if ([...subj].length > maxS) return fail(`The subject is ${[...subj].length} characters and ${EMAIL_PROVIDERS[provider].label} takes at most ${maxS}. Shorten it; nothing was sent.`);
  const b = str(body);
  if (!b.trim()) return fail('An email needs a body. Nothing was sent.');
  if (b.length > EMAIL_LIMITS.bodyChars) return fail(`The body is ${b.length} characters and the limit is ${EMAIL_LIMITS.bodyChars}. Shorten it; nothing was sent.`);
  const att = Array.isArray(attachments) ? attachments : [];
  if (att.length > EMAIL_LIMITS.attachmentsPerMessage) return fail(`An email takes at most ${EMAIL_LIMITS.attachmentsPerMessage} attachments; this one has ${att.length}. Nothing was sent.`);
  return { ok: true, to: T.list, cc: C.list, bcc: B.list, subject: subj, body: b, recipients: total };
}
/** Attachment bytes, once fetched: total size, refused by the documented caps. */
export function checkAttachments(files) {
  const list = Array.isArray(files) ? files : [];
  let total = 0;
  for (const f of list) { const n = Number(f?.bytes?.length) || 0; if (!n) return fail(`The attachment "${str(f?.name) || 'file'}" came back empty. Nothing was sent.`); total += n; }
  if (total > EMAIL_LIMITS.attachmentsTotalBytes) return fail(`The attachments add up to ${(total / 1048576).toFixed(1)} MB and one email carries at most ${EMAIL_LIMITS.attachmentsTotalBytes / 1048576} MB. Send a link to the file instead; nothing was sent.`);
  return { ok: true, total };
}
