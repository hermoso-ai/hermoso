import { hooks } from '@hermoso/core';
import { str } from './util.js';
import { checkMessage, isEmailProvider } from './limits.js';
import { normalizeOutgoing } from './providers/common.js';
import { EmailProviderError } from './providers/errors.js';
import { sendOnce, createClaimStore } from './send-once.js';
import { finishComplianceEmail, listUnsubscribeHeaders, unsubToken, unsubUrl, complianceFooter, withFooter, COMMERCIAL_PURPOSES } from './compliance.js';
import { footerHtml } from './html.js';

/** A send this package refused before any provider was called. `kind`: invalid | suppressed | abuse | compliance | rate. */
export class EmailRefused extends Error {
  constructor(message, { kind = 'invalid', status = 422, ...extra } = {}) { super(message); this.name = 'EmailRefused'; Object.assign(this, { kind, status, notSent: true, ...extra }); }
}

/**
 * createSender({ provider, suppression?, brake?, claims?, identity?, unsubscribe?, account?, mailbox?, purpose? })
 *   unsubscribe: { baseUrl, secret, mailto?, list? } — the one-click URL is `${baseUrl}?t=<signed token>`.
 * send(message, { idempotencyKey, ip, purpose, bulk, oneToOne, mailbox, account }) →
 *   { ok:true, result } | { ok:true, skipped:'already_sent' }; throws EmailRefused or EmailProviderError.
 */
export function createSender({ provider, suppression = null, brake = null, claims = createClaimStore(), identity = null, unsubscribe = null, account = null, mailbox = 'default', purpose: defaultPurpose = 'transactional' } = {}) {
  if (!provider || typeof provider.send !== 'function') throw new Error('createSender needs a provider (providers/index.js).');
  return {
    async send(message, { idempotencyKey = '', ip = null, purpose = defaultPurpose, bulk = false, oneToOne = false, mailbox: mb = mailbox, account: acct = account } = {}) {
      let m;
      try { m = normalizeOutgoing(message); } catch (e) { throw new EmailRefused(e.message, { kind: 'invalid', status: 400 }); }
      if (isEmailProvider(provider.name)) {
        const c = checkMessage({ provider: provider.name, to: m.to, cc: m.cc, bcc: m.bcc, subject: m.subject, body: m.text || m.html, attachments: m.attachments });
        if (!c.ok) throw new EmailRefused(c.error, { kind: 'invalid', status: 400 });
      }
      const rcpt = [...m.to, ...m.cc, ...m.bcc].map((a) => a.email);
      if (suppression) {
        const hit = await suppression.filter(rcpt);
        if (hit.length) throw new EmailRefused(`Not sent: ${hit.map((h) => `${h.email} (${h.source === 'bounce' ? 'bounced' : h.source === 'complaint' ? 'reported spam' : h.source === 'unsubscribe' ? 'unsubscribed' : 'suppressed'})`).join(', ')} ${hit.length === 1 ? 'is' : 'are'} on the do-not-email list.`, { kind: 'suppressed', suppressed: hit });
        if (bulk) for (const e of rcpt) if (await suppression.softBouncedRecently(e)) throw new EmailRefused(`Not sent: ${e} soft-bounced recently (for example a full mailbox), so a bulk send skips it for now.`, { kind: 'suppressed', softBounced: e });
      }
      const verdict = await hooks.abuse.check({ event: 'email.send', account: acct, ip, meta: { provider: provider.name, recipients: rcpt.length, purpose, bulk: !!bulk } });
      if (verdict && verdict.allow === false) throw new EmailRefused(verdict.message || verdict.reason || 'This send is not allowed right now.', { kind: 'abuse', status: 403, reason: verdict.reason || null });
      const out = { ...message };
      if (COMMERCIAL_PURPOSES.includes(purpose)) {
        let link = '';
        if (unsubscribe?.baseUrl && unsubscribe?.secret) {
          link = unsubUrl(unsubscribe.baseUrl, unsubToken({ account: acct || '', list: unsubscribe.list || '', email: m.to[0].email }, unsubscribe.secret));
          out.headers = { ...(message.headers || {}), ...listUnsubscribeHeaders(link, { mailto: unsubscribe.mailto || '' }) };
        }
        if (identity) {
          out.text = withFooter(str(message.text), complianceFooter(identity, link));
          if (message.html) out.html = `${str(message.html)}${footerHtml(identity, link)}`;
        }
        const fin = finishComplianceEmail({ html: str(out.html || ''), text: str(out.text || ''), headers: out.headers || {}, purpose, postal: identity?.postalAddress || '', senderName: identity?.senderName || identity?.company || '', oneToOne, unsubPath: unsubscribe?.baseUrl ? new RegExp(new URL(unsubscribe.baseUrl).pathname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : /\/unsubscribe\b/ });
        if (fin.gaps.length) throw new EmailRefused(`This ${purpose} email was not sent: it is missing ${fin.gaps.join(', ')}.`, { kind: 'compliance', gaps: fin.gaps });
        out.headers = fin.headers; out.text = fin.text;
      }
      let slot = null;
      if (brake) {
        const r = await brake.reserve({ mailbox: mb, to: rcpt });
        if (!r.ok) throw new EmailRefused(`Not sent: the sending limit (${r.why.replace(/_/g, ' ')}${r.domain ? ` for ${r.domain}` : ''}) is reached; a slot frees at ${new Date(r.freeAt).toISOString()}.`, { kind: 'rate', status: 429, why: r.why, freeAt: r.freeAt });
        slot = r.slot;
      }
      try {
        const result = await sendOnce({ key: idempotencyKey || '', claim: (k) => claims.claim(k), release: (k) => claims.release(k), deliver: () => provider.send(out, { idempotencyKey }) });
        if (result?.skipped) { if (slot) await brake.release(slot); return { ok: true, skipped: result.skipped }; }
        for (const r of result.rejected || []) await foldRecipientRefusal(suppression, r);
        await hooks.audit.record({ type: 'email.sent', provider: provider.name, account: acct, mailbox: mb, recipients: rcpt.length, id: result.id || null, messageId: result.messageId || null, purpose });
        return { ok: true, result };
      } catch (e) {
        if (e?.notSent && slot) await brake.release(slot);
        if (e instanceof EmailProviderError) for (const r of e.recipients || []) await foldRecipientRefusal(suppression, r);
        else if (e?.kind === 'mailbox_full' && suppression) for (const a of rcpt) await suppression.applyEvent({ kind: 'soft_bounce', to: [a], at: Date.now(), reason: 'mailbox full' });
        await hooks.audit.record({ type: 'email.failed', provider: provider.name, account: acct, mailbox: mb, recipients: rcpt.length, kind: e?.kind || 'error', notSent: !!e?.notSent, unknownOutcome: !!e?.unknownOutcome });
        throw e;
      }
    },
  };
}
/** A per-recipient refusal: a bad address is suppressed; a full mailbox or a temporary refusal is only remembered. */
async function foldRecipientRefusal(suppression, r) {
  if (!suppression || !r?.email) return;
  if (r.kind === 'recipient' || r.kind === 'suppressed') await suppression.add([r.email], { source: 'bounce', reason: r.reason || 'refused by the mail server' });
  else if (r.kind === 'mailbox_full' || r.kind === 'temporary') await suppression.applyEvent({ kind: 'soft_bounce', to: [r.email], at: Date.now(), reason: r.reason || r.kind });
}
