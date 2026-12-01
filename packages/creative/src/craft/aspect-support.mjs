
/** Does this catalog row declare the asked frame? A row with no `aspectRatios` declares nothing and is not judged. */
export function modelDeclaresAspect(entry, asked) {
  const list = entry && Array.isArray(entry.aspects || entry.aspectRatios) ? (entry.aspects || entry.aspectRatios) : null;
  if (!list || !list.length) return true;
  return list.includes(String(asked || ''));
}

/** Can this row hold a single clip of `seconds`? `0` (unstated) never disqualifies anything. */
function fitsDuration(entry, seconds) {
  const want = Math.round(Number(seconds) || 0);
  if (!want) return true;
  const durs = Array.isArray(entry && entry.durations) ? entry.durations.filter(n => Number(n) > 0) : [];
  if (!durs.length) return true;
  return want <= Math.max(...durs) + 3;
}

export function aspectSupportVerdict(o = {}) {
  const asked = String(o.asked || '').trim();
  const catalog = Array.isArray(o.catalog) ? o.catalog.filter(Boolean) : [];
  if (!asked || !catalog.length) return { action: 'ok', model: o.model || '', note: '' };

  const pick = catalog.find(m => m.id === o.model) || catalog[0];
  if (!pick || modelDeclaresAspect(pick, asked)) return { action: 'ok', model: pick ? pick.id : (o.model || ''), note: '' };

  const label = (m) => (m && (m.label || m.id)) || 'This model';
  const supported = (pick.aspects || pick.aspectRatios || []).slice();
  const autoAllowed = typeof o.autoAllowed === 'function' ? o.autoAllowed : () => true;
  const fits = (m) => modelDeclaresAspect(m, asked) && fitsDuration(m, o.durationSeconds);
  const alternatives = catalog.filter(fits).map(m => m.id);

  if (!o.modelExplicit) {
    const target = catalog.find(m => fits(m) && autoAllowed(m.id));
    if (target) {
      return { action: 'swap', model: target.id, note: `${label(pick)} renders ${supported.join(', ')}, so a ${asked} render was routed to ${label(target)}, which holds that frame.`, supported, alternatives };
    }
    return {
      action: 'refuse', model: pick.id, supported, alternatives,
      message: `No video model this render can be routed to automatically holds a ${asked} frame${supported.length ? ` (${label(pick)} renders ${supported.join(', ')})` : ''}. ${alternatives.length ? `Name one of these in \`model\` to get ${asked}: ${alternatives.slice(0, 3).join(', ')}.` : `Ask for one of: ${supported.join(', ')}.`} Nothing was rendered.`,
    };
  }
  return {
    action: 'refuse', model: pick.id, supported, alternatives,
    message: `${label(pick)} renders ${supported.join(', ')} — it cannot render ${asked}, so nothing was rendered.${alternatives.length ? ` For ${asked}, either ask for one of ${supported.join(', ')} on ${label(pick)}, or name one of these models instead: ${alternatives.slice(0, 3).join(', ')}.` : ` Ask for one of ${supported.join(', ')} instead.`}`,
  };
}
