
const SAME = { slack: ['slack_app'], discord: ['discord_app'], wordpress: ['wordpress_com'] };
const NOT_A_CHOICE = new Set(['webhook', 'slack_app', 'discord_app']);
export function connectLinksText({ tpl = '', offered = [], connected = [], info = (p) => ({ name: p, group: 'data' }) } = {}) {
  if (typeof tpl !== 'string' || !tpl.includes('{provider}')) return '';
  const on = new Set(connected), link = (p) => tpl.replace('{provider}', encodeURIComponent(p));
  const off = [...new Set(offered)].filter((p) => typeof p === 'string' && /^[a-z_]{1,40}$/.test(p) && !NOT_A_CHOICE.has(p) && !on.has(p) && !(SAME[p] || []).some((q) => on.has(q)));
  if (!off.length) return '';
  const rows = off.map((p) => ({ p, ...info(p) })), posts = rows.filter((r) => r.group === 'channels'), rest = rows.filter((r) => r.group !== 'channels');
  return 'Not connected yet, and every one of these can be connected now. Asked how to connect one, give the user its own link: it opens that account in Hermoso, ready to connect.'
    + (posts.length ? ` ${posts.map((r) => `${r.name}: ${link(r.p)}`).join(' · ')}.` : '')
    + (rest.length ? ` For the others the link is ${link('ID').replace('connect=ID', 'connect=<id>')}, with the id for <id>: ${rest.map((r) => (r.name.toLowerCase().replace(/[^a-z]/g, '') === r.p.replace(/_/g, '') ? r.p : `${r.p} (${r.name})`)).join(', ')}.` : '');
}
