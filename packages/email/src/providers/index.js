import { createSendgridProvider } from './sendgrid.js';
import { createResendProvider } from './resend.js';
import { createPostmarkProvider } from './postmark.js';
import { createMailgunProvider } from './mailgun.js';
import { createSesProvider } from './ses.js';
import { createSmtpProvider } from './smtp.js';
import { createGmailProvider } from './gmail.js';
import { createOutlookProvider } from './outlook.js';

export { createSendgridProvider, sendgridPayload, SENDGRID_SEND_URL, SENDGRID_TRACKING_OFF } from './sendgrid.js';
export { createResendProvider, resendPayload, RESEND_SEND_URL } from './resend.js';
export { createPostmarkProvider, postmarkPayload, POSTMARK_SEND_URL } from './postmark.js';
export { createMailgunProvider, mailgunForm, MAILGUN_BASES } from './mailgun.js';
export { createSesProvider, signV4 } from './ses.js';
export { createSmtpProvider, smtpSendError } from './smtp.js';
export { createGmailProvider, GMAIL_BASE } from './gmail.js';
export { createOutlookProvider, GRAPH_BASE } from './outlook.js';
export { EmailProviderError, httpError, networkError, smtpError, scrubSecrets, NEVER_LEFT } from './errors.js';
export { normalizeOutgoing } from './common.js';

const FACTORIES = { sendgrid: createSendgridProvider, resend: createResendProvider, postmark: createPostmarkProvider, mailgun: createMailgunProvider, ses: createSesProvider, smtp: createSmtpProvider, gmail: createGmailProvider, outlook: createOutlookProvider };
export const PROVIDER_NAMES = Object.freeze(Object.keys(FACTORIES));
/** createProvider('resend', { apiKey }) — one entry point for config-driven hosts. */
export function createProvider(name, config = {}) {
  const f = FACTORIES[String(name)];
  if (!f) throw new Error(`Unknown email provider "${name}". Known: ${PROVIDER_NAMES.join(', ')}.`);
  return f(config);
}
/**
 * Build a provider from the user's own credentials held in core's credentialStore (get(account, provider) → config).
 * The credentials never leave the host: they are read at call time and passed straight to the adapter.
 */
export async function providerFromCredentials(credentialStore, account, name, extra = {}) {
  if (!credentialStore || typeof credentialStore.get !== 'function') throw new Error('A credentialStore with get(account, provider) is needed.');
  const cfg = await credentialStore.get(account, name);
  if (!cfg) throw Object.assign(new Error(`No ${name} credentials are connected for this account.`), { status: 401, connector: name });
  return createProvider(name, { ...cfg, ...extra });
}
