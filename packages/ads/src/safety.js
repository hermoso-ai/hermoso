import { AdsError } from './errors.js';


export const STATUS = Object.freeze({ ACTIVE: 'ACTIVE', PAUSED: 'PAUSED', ARCHIVED: 'ARCHIVED' });

export function normalizeStatus(s) {
  const v = String(s ?? '').trim().toUpperCase();
  if (['ACTIVE', 'ENABLE', 'ENABLED', 'ON', 'RUNNING', 'LIVE'].includes(v)) return STATUS.ACTIVE;
  if (['PAUSED', 'PAUSE', 'DISABLE', 'DISABLED', 'OFF', 'STOPPED'].includes(v)) return STATUS.PAUSED;
  if (['ARCHIVED', 'ARCHIVE'].includes(v)) return STATUS.ARCHIVED;
  throw new AdsError('validation', `status must be ACTIVE, PAUSED or ARCHIVED (got "${s}")`, { field: 'status' });
}

/** Refuse a create that asks to start live. Returns nothing; throws when refused. */
export function assertBornPaused(args, what = 'object') {
  if (args?.status == null) return;
  const s = normalizeStatus(args.status);
  if (s === STATUS.ACTIVE) {
    throw new AdsError('refused',
      `A new ${what} is always created paused so nothing spends by accident. Create it, check it, then call setStatus with status ACTIVE and confirm: true.`,
      { field: 'status' });
  }
}

export function requireConfirm(args, action) {
  if (args?.confirm === true) return;
  throw new AdsError('confirm_required',
    `${action} can spend money or cannot be undone. Check with the account owner, then repeat the call with confirm: true.`);
}

/** setStatus: activation needs confirm; pausing and archiving-by-pause never do. */
export function gateStatus(args) {
  const status = normalizeStatus(args?.status);
  if (status === STATUS.ACTIVE) requireConfirm(args, 'Turning this on');
  return status;
}

/**
 * setBudget: raising (or setting when the current value is unknown) needs confirm;
 * lowering is free. `current` is in the same plain units as `amount`, or null when unknown.
 */
export function gateBudget(args, current = null) {
  const amount = Number(args?.amount);
  if (current != null && Number.isFinite(Number(current)) && amount <= Number(current)) return;
  requireConfirm(args, current == null ? 'Changing a budget' : `Raising the budget from ${current} to ${amount}`);
}

/**
 * Delete/archive blast-radius gate.
 * radius = { what, name, children: [{ label, count }], live, spend }
 * Every delete needs confirm: true. A "heavy" target (it still has children, it is live, or it
 * has spent money) also needs the caller to echo its exact name (confirmName) and the total
 * number of child objects (confirmChildren). Echoing forces whoever is driving to have actually
 * looked at what goes, which a bare boolean never does.
 */
export function gateDelete(args, radius = {}) {
  const what = radius.what ?? 'object';
  requireConfirm(args, `Deleting this ${what}`);
  const kids = (radius.children ?? []).filter((c) => c.count > 0);
  const total = kids.reduce((n, c) => n + c.count, 0);
  const heavy = total > 0 || radius.live || Number(radius.spend) > 0;
  if (!heavy) return;
  const parts = [];
  if (kids.length) parts.push(kids.map((c) => `${c.count} ${c.label}`).join(', ') + ' underneath');
  if (radius.live) parts.push('it is live');
  if (Number(radius.spend) > 0) parts.push(`it has spent ${radius.spend}`);
  const nameOk = radius.name == null || args.confirmName === radius.name;
  const countOk = Number(args.confirmChildren ?? 0) === total;
  if (!nameOk || !countOk) {
    throw new AdsError('confirm_required',
      `This ${what}${radius.name ? ` ("${radius.name}")` : ''} is not empty: ${parts.join('; ')}. ` +
      `To delete it anyway repeat with confirm: true, confirmName: ${radius.name != null ? JSON.stringify(radius.name) : '(not needed)'} and confirmChildren: ${total}.` +
      (radius.note ? ` ${radius.note}` : ''),
      { hint: { name: radius.name, children: total, live: !!radius.live } });
  }
}

/** Refuse-never-truncate. */
export function checkLength(field, value, max) {
  if (value == null) return value;
  const s = String(value);
  const length = [...s].length;
  if (length > max) {
    throw new AdsError('validation',
      `${field} is ${length} characters; this platform allows ${max}. Shorten it (nothing was sent or truncated).`,
      { field, max, length });
  }
  return s;
}

export function requireArgs(args, names, op) {
  const missing = names.filter((n) => args?.[n] == null || args[n] === '');
  if (missing.length) {
    throw new AdsError('validation', `${op} needs ${missing.join(', ')}`, { field: missing[0] });
  }
}
