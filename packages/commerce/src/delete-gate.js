
export const TERMINALS = {
  delete: { verb: 'delete', past: 'deleted', hard: true },
  removed: { verb: 'remove', past: 'removed', hard: true },
  archive: { verb: 'archive', past: 'archived', hard: false },
};

const s = (v) => String(v ?? '').trim();
const norm = (v) => s(v).toLowerCase().replace(/\s+/g, ' ');
const n0 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Normalise what a reader gathered into the one shape the gate and the sentence consume. Omitted means "not known", not zero. */
export function deleteRadius(x = {}) {
  const children = (Array.isArray(x.children) ? x.children : []).map((c) => ({ label: s(c?.label), count: n0(c?.count) })).filter((c) => c.label && c.count > 0);
  const total = children.reduce((a, c) => a + c.count, 0);
  const spendKnown = x.spendUsd != null && Number.isFinite(Number(x.spendUsd));
  return {
    platform: s(x.platform), label: s(x.label) || 'object', name: s(x.name), fullName: s(x.fullName) || s(x.name), id: s(x.id),
    status: s(x.status), live: x.live === true, statusKnown: x.status != null && s(x.status) !== '',
    children, total, childrenKnown: x.childrenKnown !== false,
    spendUsd: spendKnown ? Number(x.spendUsd) : null, spendKnown, currency: s(x.currency).toUpperCase(),
    population: x.population && n0(x.population.count) > 0 ? { label: s(x.population.label) || 'people', count: n0(x.population.count) } : null,
    organic: x.organic === true, emptyLine: s(x.emptyLine),
    terminal: TERMINALS[x.terminal] ? s(x.terminal) : 'delete', cascades: x.cascades !== false, reversible: x.reversible === true, vendorNote: s(x.vendorNote),
  };
}

export const radiusHeavy = (r) => r.total > 0 || r.live === true || (r.spendKnown && r.spendUsd > 0) || !!r.population;

/** The facts a heavy target demands back. */
export function requiredEchoes(r) {
  if (!radiusHeavy(r)) return [];
  const need = [];
  if (r.name) need.push('confirmName');
  if (r.total > 0) need.push('confirmChildren');
  return need;
}

const money = (v, cur) => (cur ? `${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}` : `${Number(v).toFixed(2)}`);

/** The sentence a person reads before approving: it leads with what cannot be rebuilt. */
export function blastSentence(r) {
  const t = TERMINALS[r.terminal] || TERMINALS.delete;
  const who = `${r.label} ${r.name ? `“${r.name}” (${r.id})` : r.id}`;
  const takes = [];
  if (r.total > 0) takes.push(r.children.map((c) => `${c.count} ${c.label}`).join(', '));
  if (r.population) takes.push(`~${r.population.count.toLocaleString('en-US')} ${r.population.label}, which cannot be rebuilt`);
  const facts = [];
  if (r.live) facts.push('It is LIVE right now.');
  if (r.spendKnown && r.spendUsd > 0) facts.push(`It has already spent ${money(r.spendUsd, r.currency)}.`);
  const verb = t.verb === 'delete' ? 'Deleting' : t.verb === 'remove' ? 'Removing' : 'Archiving';
  const head = takes.length ? `${verb} ${who} takes ${takes.join('; ')}.${facts.length ? ` ${facts.join(' ')}` : ''}`
    : facts.length ? `${verb} ${who}. ${facts.join(' ')}`
      : r.organic ? (r.emptyLine ? `${who} ${r.emptyLine}` : `${who} has nothing under it to lose.`)
        : `${who} has no children, is not serving${r.spendKnown ? ' and has spent nothing' : ''}: there is nothing under it to lose.`;
  const unknowns = [];
  if (!r.childrenKnown) unknowns.push('what is underneath it could not be read, so this list may be short');
  if (!r.statusKnown && !r.organic) unknowns.push('its current status could not be read');
  const caveat = unknowns.length ? ` Note: ${unknowns.join('; ')}.` : '';
  const perm = r.reversible ? '' : ` This is ${t.past === 'deleted' ? 'permanent' : `${t.past} and cannot be undone`}.`;
  return `${head}${caveat}${perm}${r.vendorNote ? ` ${r.vendorNote}` : ''}`;
}

/** THE GATE: a refusal `{ error, need[] }` naming the exact call that satisfies it, or null to proceed. */
export function deleteGate(r, { confirm, confirmName, confirmChildren } = {}) {
  const need = requiredEchoes(r);
  const sentence = blastSentence(r);
  const tail = need.length ? ` plus ${need.map((k) => (k === 'confirmName' ? `confirmName="${r.name}"` : `confirmChildren=${r.total}`)).join(' and ')}` : '';
  if (confirm !== true) return { need, error: `${sentence} Show the user exactly what is listed here, get an unambiguous yes, then call again with confirm:true${tail}.` };
  if (!need.length) return null;
  if (need.includes('confirmName')) {
    const given = s(confirmName);
    if (norm(given) !== norm(r.name) && !(r.fullName && norm(given) === norm(r.fullName))) {
      return { need, error: `${sentence} Confirming is not enough for this one: pass confirmName set to its exact name (“${r.name}”).${given ? ` You passed “${given}”.` : ''}${need.includes('confirmChildren') ? ` It also needs confirmChildren=${r.total}.` : ''}` };
    }
  }
  if (need.includes('confirmChildren') && Number(confirmChildren) !== r.total) return { need, error: `${sentence} Pass confirmChildren=${r.total} to acknowledge everything that goes with it.` };
  return null;
}

/** gone | present | unknown: the read-back verdict, never the vendor's 2xx. */
export function deleteVerdict({ readOk, stillResolves, liveStatus, terminalStatuses = [] }) {
  if (readOk !== true) return 'unknown';
  if (stillResolves !== true) return 'gone';
  return new Set(terminalStatuses.map(norm)).has(norm(liveStatus)) ? 'gone' : 'present';
}

/** The sentence a delete prints, built from the verdict. */
export function deleteNote(r, verdict, extra = '') {
  const t = TERMINALS[r.terminal] || TERMINALS.delete;
  const who = `${r.label} ${r.name ? `“${r.name}” (${r.id})` : r.id}`;
  const where = r.platform ? ` on ${r.platform.replace(/_/g, ' ')}` : '';
  const head = verdict === 'gone' ? `Confirmed by reading it back: ${who}${where} is ${t.past}.`
    : verdict === 'present' ? `NOT CONFIRMED: the request was accepted but ${who}${where} still reads back as present.`
      : `COULD NOT TELL: the ${t.verb} was accepted but the read-back that would prove it failed.`;
  const kids = r.children.map((c) => `${c.count} ${c.label}`).join(', ');
  const childLine = r.total > 0 && verdict === 'gone' ? (r.cascades ? ` ${kids} went with it.` : ` ${kids} were NOT ${t.past} with it.`) : '';
  return `${head}${childLine}${extra ? ` ${extra}` : ''}${r.vendorNote && verdict === 'gone' ? ` ${r.vendorNote}` : ''}`;
}
