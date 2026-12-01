
export const GATED = Object.freeze(['outward', 'spend', 'delete']);

export const OUTWARD_RE = /^(?:post_to_|post_|publish_|schedule_|reschedule_|send_|reply_to_|comment_on_|repost_|answer_|respond_|like_|react_to_|share_|invite_|broadcast_|enroll_|launch_|deploy_)/;
export const DELETE_RE = /^(?:delete_|remove_|disconnect_|purge_|erase_|unpublish_)/;
const ADS_NAME_RE = /campaign|ad_?set|ad_?group|(?:^|_)ads?(?:_|$)|budget|bid|boost/;
const BUDGET_NAME_RE = /(?:_budget|_bid|_bidding)$|^(?:activate|resume|boost|increase)_/;
const ACTIVE_VALUES = /^(?:active|enabled|enable|on|live|running|resume|delivering)$/i;

const short = (v, n = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const human = (name) => name.replace(/_/g, ' ');

function argsTouchActivation(args) {
  if (!args || typeof args !== 'object') return false;
  for (const k of ['status', 'state', 'effectiveStatus', 'operationStatus']) if (typeof args[k] === 'string' && ACTIVE_VALUES.test(args[k])) return true;
  return false;
}
function argsTouchBudget(args) {
  if (!args || typeof args !== 'object') return false;
  return Object.keys(args).some((k) => /budget|bid_amount|bidamount|spend_cap|spendcap|daily_?budget|lifetime_?budget/i.test(k) && args[k] != null && args[k] !== '');
}

/** A sentence describing the call, for an approval card. */
export function describeCall(tool, args, kind) {
  const target = short(args?.name || args?.title || args?.id || args?.campaignId || args?.campaign_id || args?.text || args?.caption || args?.message || '', 60);
  const what = `${human(tool.name)}${target ? `: "${target}"` : ''}`;
  if (kind === 'spend') return `This can spend money on your ad account (${what}).`;
  if (kind === 'outward') return `Other people will see this (${what}).`;
  if (kind === 'delete') return `This deletes something and cannot be undone (${what}).`;
  return what;
}

/** Classify one call. Returns { kind, gated, summary }. */
export function classifyCall(tool, args = {}) {
  const ann = tool?.annotations || {};
  const name = String(tool?.name || '');
  let kind;
  if (tool?.gate) {
    const g = tool.gate(args);
    if (g === null || g === false) kind = ann.readOnlyHint ? 'read' : 'write';
    else if (g && GATED.includes(g.kind)) return { kind: g.kind, gated: true, summary: g.summary || describeCall(tool, args, g.kind) };
  }
  if (!kind) {
    const adsObject = ADS_NAME_RE.test(name);
    if (ann.readOnlyHint) kind = 'read';
    else if (ann.spends === true) kind = 'spend';
    else if (ann.spends !== false && adsObject && (argsTouchActivation(args) || argsTouchBudget(args) || BUDGET_NAME_RE.test(name))) kind = 'spend';
    else if (ann.outward === true || (ann.outward !== false && OUTWARD_RE.test(name))) kind = 'outward';
    else if (ann.destructiveHint === true || DELETE_RE.test(name)) kind = 'delete';
    else kind = 'write';
  }
  const gated = GATED.includes(kind);
  return { kind, gated, summary: gated ? describeCall(tool, args, kind) : '' };
}
