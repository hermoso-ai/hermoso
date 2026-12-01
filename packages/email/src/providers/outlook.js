import { str } from '../util.js';
import { EMAIL_LIMITS } from '../limits.js';
import { normalizeOutgoing, requestJson } from './common.js';
import { httpError, EmailProviderError } from './errors.js';

export const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const enc = encodeURIComponent;
const recips = (list) => (list || []).map((a) => ({ emailAddress: { address: a.email, ...(a.name ? { name: a.name } : {}) } }));
const MSG_SELECT = 'id,conversationId,internetMessageId,isDraft,subject,sentDateTime';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** createOutlookProvider({ accessToken | getAccessToken, fetch, baseUrl, readBackWaitMs, timeoutMs }) → { name, send(message, { onDraft, replyToId }), draftFate(id) } */
export function createOutlookProvider({ accessToken = '', getAccessToken = null, fetch = globalThis.fetch, baseUrl = GRAPH_BASE, readBackWaitMs = 700, timeoutMs = 60_000 } = {}) {
  if (!accessToken && typeof getAccessToken !== 'function') throw new Error('Outlook needs an OAuth access token (accessToken or getAccessToken).');
  const base = baseUrl.replace(/\/+$/, '');
  const errorOf = (status, b) => { const e = b?.error || {}; const code = str(e.code); return httpError('outlook', status, e.message || code, { vendorCode: code, label: 'Outlook', ...(/ErrorSendAsDenied|ErrorAccessDenied/.test(code) ? { kind: 'auth' } : /ErrorExceededMessageLimit|SubmissionQuotaExceeded|MailboxSendLimit/i.test(code) ? { kind: 'blocked' } : /ErrorMessageSizeExceeded/.test(code) ? { kind: 'size' } : {}) }); };
  const call = async (token, method, path, body, extraHeaders = {}) => {
    const isJson = body && !Buffer.isBuffer(body) && typeof body === 'object';
    return (await requestJson('outlook', fetch, path.startsWith('http') ? path : `${base}${path}`, { method, headers: { Authorization: `Bearer ${token}`, Prefer: 'IdType="ImmutableId"', ...(isJson ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders }, ...(body != null ? { body: isJson ? JSON.stringify(body) : body } : {}) }, { timeoutMs, label: 'Outlook', errorOf })).body;
  };
  const draftFate = async (token, draftId) => {
    try { const d = await call(token, 'GET', `/me/messages/${enc(draftId)}?$select=${MSG_SELECT}`); if (d?.isDraft === false) return { fate: 'sent', message: d }; if (d?.isDraft === true) return { fate: 'draft', message: d }; return { fate: 'unknown' }; }
    catch { return { fate: 'unknown' }; }
  };
  const attach = async (token, draftId, file) => {
    const size = file.bytes.length;
    if (size < EMAIL_LIMITS.outlookInlineAttachmentBytes) {
      await call(token, 'POST', `/me/messages/${enc(draftId)}/attachments`, { '@odata.type': '#microsoft.graph.fileAttachment', name: file.name, contentType: file.mime, contentBytes: file.bytes.toString('base64') });
      return;
    }
    const sess = await call(token, 'POST', `/me/messages/${enc(draftId)}/attachments/createUploadSession`, { AttachmentItem: { attachmentType: 'file', name: file.name, size } });
    let host = ''; try { const u = new URL(str(sess?.uploadUrl)); host = u.protocol === 'https:' ? u.hostname : ''; } catch { host = ''; }
    if (!host || !/(^|\.)(office\.com|office365\.com)$/i.test(host)) throw new EmailProviderError('Outlook answered with an upload address that is not Microsoft’s, so the attachment was not uploaded and nothing was sent.', { provider: 'outlook', kind: 'invalid', notSent: true });
    const step = EMAIL_LIMITS.outlookUploadChunkBytes;
    for (let at = 0; at < size; at += step) {
      const chunk = file.bytes.subarray(at, Math.min(size, at + step));
      await requestJson('outlook', fetch, sess.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(chunk.length), 'Content-Range': `bytes ${at}-${at + chunk.length - 1}/${size}` }, body: chunk }, { timeoutMs: 120_000, label: 'Outlook', errorOf });
    }
  };
  return {
    name: 'outlook',
    async draftFate(draftId) { return draftFate(accessToken || await getAccessToken(), draftId); },
    async send(message, { onDraft = null, replyToId = '' } = {}) {
      const m = normalizeOutgoing(message);
      const token = accessToken || await getAccessToken();
      const fromProp = message.sendAs?.email ? { from: { emailAddress: { address: message.sendAs.email, ...(message.sendAs.name ? { name: message.sendAs.name } : {}) } } } : {};
      const headersProp = Object.entries(m.headers).filter(([k]) => /^x-/i.test(k)).map(([name, value]) => ({ name, value }));
      const content = m.html || m.text;
      let draft;
      if (replyToId) {
        const rd = await call(token, 'POST', `/me/messages/${enc(replyToId)}/createReply`, null);
        if (!rd?.id) throw new EmailProviderError('Outlook did not return the reply draft, so nothing was sent.', { provider: 'outlook', kind: 'other', notSent: true });
        const pd = await call(token, 'PATCH', `/me/messages/${enc(rd.id)}`, { body: { contentType: m.html ? 'HTML' : 'Text', content }, toRecipients: recips(m.to), ccRecipients: recips(m.cc), bccRecipients: recips(m.bcc), ...fromProp });
        draft = { ...rd, ...(pd && typeof pd === 'object' ? pd : {}), id: rd.id };
      } else {
        draft = await call(token, 'POST', '/me/messages', { subject: m.subject, body: { contentType: m.html ? 'HTML' : 'Text', content }, toRecipients: recips(m.to), ccRecipients: recips(m.cc), bccRecipients: recips(m.bcc), ...(m.replyTo ? { replyTo: recips([m.replyTo]) } : {}), ...(headersProp.length ? { internetMessageHeaders: headersProp } : {}), ...fromProp });
      }
      if (!draft?.id) throw new EmailProviderError('Outlook did not return the draft it created, so nothing was sent.', { provider: 'outlook', kind: 'other', notSent: true });
      const dropDraft = async () => { try { await call(token, 'DELETE', `/me/messages/${enc(draft.id)}`, null); } catch {  } };
      try { for (const f of m.attachments) await attach(token, draft.id, f); } catch (e) { await dropDraft(); throw e; }
      if (onDraft) { try { await onDraft(str(draft.id)); } catch (e) { await dropDraft(); throw e; } }
      try { await call(token, 'POST', `/me/messages/${enc(draft.id)}/send`, null, { 'Content-Length': '0' }); }
      catch (e) {
        if (e?.notSent) { await dropDraft(); throw e; }
        const f = await draftFate(token, draft.id);
        if (f.fate === 'draft') { await dropDraft(); throw new EmailProviderError('Outlook did not send the message (it is still a draft). Nothing was sent; try again.', { provider: 'outlook', kind: 'temporary', notSent: true, retryable: true, cause: e }); }
        if (f.fate !== 'sent') throw new EmailProviderError('Outlook did not answer the send, so it is not known whether this was sent. Check the Sent folder before sending it again.', { provider: 'outlook', kind: 'unknown_outcome', unknownOutcome: true, cause: e });
      }
      let stored = null;
      for (let i = 0; i < 4 && !stored; i++) {
        if (i && readBackWaitMs) await sleep(readBackWaitMs * i);
        try { const d = await call(token, 'GET', `/me/messages/${enc(draft.id)}?$select=${MSG_SELECT}`); if (d && d.isDraft === false) stored = d; } catch {  }
      }
      const src = stored || draft;
      return { provider: 'outlook', id: str(draft.id), conversationId: str(src.conversationId || ''), messageId: str(src.internetMessageId || ''), readBack: stored ? 'sent' : 'accepted', accepted: [...m.to, ...m.cc, ...m.bcc].map((a) => a.email), rejected: [] };
    },
  };
}
