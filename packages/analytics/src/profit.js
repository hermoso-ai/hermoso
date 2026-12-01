
export const PROFIT_MAX_ROWS_PER_UPLOAD = 1000;
export const PROFIT_MAX_STORED_ROWS = 20000;
export const PROFIT_MAX_DAYS_BACK = 400;
export const PROFIT_METRIC_RE = /^[a-z][a-z0-9_]{0,39}$/;
export const PROFIT_REVENUE_SOURCES = Object.freeze(['uploads', 'events', 'store']);

const fail = (msg) => ({ error: msg });
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const day = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '').trim()) ? String(s).trim() : null);

/** RFC 4180 CSV → array of row arrays. Quoted fields, doubled quotes, CRLF. */
export function parseCsv(text) {
  const out = []; let row = [], f = '', q = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',' || ch === ';' || ch === '\t') { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some((x) => x.trim() !== '')) out.push(row); row = []; }
    else f += ch;
  }
  row.push(f); if (row.some((x) => x.trim() !== '')) out.push(row);
  return out;
}
const HEADER_ALIASES = { date: 'date', day: 'date', campaign_id: 'campaignId', campaignid: 'campaignId', utm_campaign: 'utmCampaign', utmcampaign: 'utmCampaign', campaign: 'campaignName', campaign_name: 'campaignName', campaignname: 'campaignName',
  ad_account_id: 'adAccountId', adaccountid: 'adAccountId', account_id: 'adAccountId', platform: 'platform', currency: 'currency' };
/** A results CSV → rows. Columns: date, one of campaign_id / utm_campaign / campaign_name, optional ad_account_id / platform /
 *  currency, and any number of metric columns (sales, revenue, qualified_leads, product_cost, refunds …). */
export function resultsFromCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return fail('The CSV needs a header row and at least one data row.');
  const head = rows[0].map((h) => String(h).trim().toLowerCase().replace(/[\s-]+/g, '_'));
  if (!head.some((h) => HEADER_ALIASES[h] === 'date')) return fail('The CSV needs a date column (YYYY-MM-DD).');
  if (!head.some((h) => ['campaignId', 'utmCampaign', 'campaignName'].includes(HEADER_ALIASES[h]))) return fail('The CSV needs a campaign_id, utm_campaign or campaign_name column.');
  return { rows: rows.slice(1).map((r) => {
    const o = { values: {} };
    head.forEach((h, i) => {
      const v = String(r[i] ?? '').trim(); if (v === '') return;
      const a = HEADER_ALIASES[h];
      if (a) o[a] = v; else if (PROFIT_METRIC_RE.test(h)) { const n = Number(v.replace(/[^\d.\-eE]/g, '')); if (v !== '' && Number.isFinite(n)) o.values[h] = n; }
    });
    return o;
  }) };
}

/** Validate uploaded rows. Each needs a date (≤400 days ago, not in the future), exactly one campaign reference and 1-20
 *  non-negative metric values. Returns {rows} or {error} naming the first bad row; nothing is saved on an error. */
export function profitRowsCheck(rows, { now = Date.now() } = {}) {
  if (!Array.isArray(rows) || !rows.length) return fail('Pass rows (or csv): one row per campaign per day.');
  if (rows.length > PROFIT_MAX_ROWS_PER_UPLOAD) return fail(`At most ${PROFIT_MAX_ROWS_PER_UPLOAD} rows per upload; this had ${rows.length}. Nothing was saved.`);
  const today = new Date(now).toISOString().slice(0, 10), oldest = new Date(now - PROFIT_MAX_DAYS_BACK * 864e5).toISOString().slice(0, 10);
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || {}; const at = `rows[${i}]`;
    const date = day(r.date); if (!date) return fail(`${at}.date must be YYYY-MM-DD. Nothing was saved.`);
    if (date > today) return fail(`${at}.date ${date} is in the future. Nothing was saved.`);
    if (date < oldest) return fail(`${at}.date ${date} is more than ${PROFIT_MAX_DAYS_BACK} days ago. Nothing was saved.`);
    const refs = ['campaignId', 'utmCampaign', 'campaignName'].filter((k) => r[k] != null && String(r[k]).trim());
    if (refs.length !== 1) return fail(`${at} needs exactly one of campaignId, utmCampaign or campaignName (it has ${refs.length ? refs.join(' and ') : 'none'}). Nothing was saved.`);
    const vals = r.values && typeof r.values === 'object' ? r.values : {};
    const entries = Object.entries(vals);
    if (!entries.length || entries.length > 20) return fail(`${at}.values needs 1 to 20 metrics, for example {"sales": 2, "revenue": 180}. Nothing was saved.`);
    const values = {};
    for (const [k, v] of entries) {
      if (!PROFIT_METRIC_RE.test(k)) return fail(`${at}.values key "${k}" must be snake_case, up to 40 characters. Nothing was saved.`);
      const n = Number(v); if (!Number.isFinite(n) || n < 0) return fail(`${at}.values.${k} must be a number of 0 or more. Nothing was saved.`);
      values[k] = n;
    }
    const currency = r.currency ? String(r.currency).trim().toUpperCase() : null;
    if (currency && !/^[A-Z]{3}$/.test(currency)) return fail(`${at}.currency must be a 3-letter code. Nothing was saved.`);
    out.push({ date, ref: refs[0], refValue: String(r[refs[0]]).trim().slice(0, 300), adAccountId: r.adAccountId ? String(r.adAccountId).trim().slice(0, 64) : null, platform: r.platform ? String(r.platform).trim().toLowerCase().slice(0, 40) : null, currency, values });
  }
  return { rows: out };
}
export const profitRowKey = (r) => `${r.ref}|${r.refValue.toLowerCase()}|${r.adAccountId || ''}|${r.platform || ''}|${r.date}`;
/** Re-sending a day replaces it (the row's whole value set, so a metric removed from a re-send is removed). */
export function profitMergeRows(store = {}, rows, { now = Date.now(), uploadId = null } = {}) {
  const next = { ...(store || {}) }; let replaced = 0, added = 0;
  for (const r of rows) { const k = profitRowKey(r); if (next[k]) replaced++; else added++; next[k] = { ...r, uploadedAt: now, uploadId }; }
  const oldest = new Date(now - PROFIT_MAX_DAYS_BACK * 864e5).toISOString().slice(0, 10);
  let pruned = 0;
  for (const k of Object.keys(next)) if (next[k].date < oldest) { delete next[k]; pruned++; }
  const keys = Object.keys(next);
  if (keys.length > PROFIT_MAX_STORED_ROWS) { keys.sort((a, b) => next[a].date.localeCompare(next[b].date)); for (const k of keys.slice(0, keys.length - PROFIT_MAX_STORED_ROWS)) { delete next[k]; pruned++; } }
  return { rows: next, added, replaced, pruned };
}

export function profitSettingsCheck(input = {}, prior = {}) {
  const next = { ...prior };
  if (input.profitPercent !== undefined) {
    if (input.profitPercent === null) { next.profitPercent = null; next.costPerOrder = null; }
    else { const m = Number(input.profitPercent); if (!Number.isFinite(m) || m < 0 || m > 100) return fail('profitPercent must be a number from 0 to 100 (null removes it).'); next.profitPercent = m; }
  }
  if (input.costPerOrder !== undefined) {
    if (input.costPerOrder === null) next.costPerOrder = null;
    else { const c = Number(input.costPerOrder); if (!Number.isFinite(c) || c < 0 || c > 1e6) return fail('costPerOrder must be a number from 0 to 1,000,000 in each ad account’s currency.'); next.costPerOrder = c; }
  }
  if (next.costPerOrder != null && next.profitPercent == null) return fail('costPerOrder needs a profitPercent.');
  if (input.campaignMargins !== undefined) {
    if (input.campaignMargins === null) next.campaignMargins = {};
    else if (typeof input.campaignMargins !== 'object' || Array.isArray(input.campaignMargins)) return fail('campaignMargins is an object: {"<campaign id, utm_campaign or name>": profitPercent}.');
    else {
      const cm = { ...(next.campaignMargins || {}) };
      for (const [k, v] of Object.entries(input.campaignMargins).slice(0, 500)) {
        const key = String(k).trim().toLowerCase().slice(0, 300); if (!key) continue;
        if (v === null) { delete cm[key]; continue; }
        const m = Number(v); if (!Number.isFinite(m) || m < 0 || m > 100) return fail(`campaignMargins["${k}"] must be 0 to 100 (null removes it).`);
        cm[key] = m;
      }
      next.campaignMargins = cm;
    }
  }
  return { settings: next };
}

const norm = (s) => String(s || '').trim().toLowerCase();
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '');
/**
 * spend rows (one per platform campaign: {platform, accountId, id, name, spend, currency, revenue?, conversions?})
 * + uploads (stored rows in range) + events (attributed conversion rows: {ref, sales, leads, qualifiedLeads, revenue{cur}})
 * + store (order revenue by utm_campaign: {campaign, orders, revenue{cur}})
 * → one row per campaign with its revenue source, profit and POAS.
 * Matching, strongest first: a platform campaign id, then the utm_campaign, then the campaign name (case-insensitive).
 * Revenue per campaign comes from ONE source, in order: the brand's uploads (their own numbers win), else conversion
 * events sent through the hub, else Shopify / Stripe orders matched by their UTM tags. Summing them would count a sale
 * twice whenever the same order arrived by two routes, so they are never added together; the row says which it used.
 */
export function computeCampaignProfit({ spend = [], uploads = [], events = [], store = [], settings = {}, utmOf = () => null, eventMetrics = [] }) {
  const camps = spend.map((s) => ({ platform: s.platform, platformLabel: s.platformLabel || s.platform, adAccountId: String(s.accountId || ''), campaignId: String(s.id || ''), campaignName: s.name || '', status: s.status || null,
    spend: Number(s.spend) || 0, spendCurrency: s.currency || null, impressions: s.impressions != null && Number.isFinite(Number(s.impressions)) ? Number(s.impressions) : null, clicks: s.clicks != null && Number.isFinite(Number(s.clicks)) ? Number(s.clicks) : null, _em: {}, platformReported: { conversions: s.conversions ?? null, revenue: s.revenue ?? null }, utm: utmOf(s) || null,
    _up: [], _ev: [], _st: [] }));
  const byId = new Map(camps.map((c) => [c.campaignId, c]));
  const find = (ref, { platform, adAccountId } = {}) => {
    const ok = (c) => (!platform || !c.platform || c.platform === platform || c.platform.startsWith(platform)) && (!adAccountId || !c.adAccountId || c.adAccountId === String(adAccountId).replace(/^act_/, ''));
    if (ref.campaignId) { const c = byId.get(String(ref.campaignId)); if (c && ok(c)) return c; }
    if (ref.utmCampaign) { const c = camps.find((x) => ok(x) && x.utm && norm(x.utm) === norm(ref.utmCampaign)) || camps.find((x) => ok(x) && norm(x.campaignName) === norm(ref.utmCampaign)) || camps.find((x) => ok(x) && slug(ref.utmCampaign) && slug(x.campaignName) === slug(ref.utmCampaign)) || (/^\d{6,}$/.test(String(ref.utmCampaign)) ? byId.get(String(ref.utmCampaign)) : null); if (c) return c; }
    if (ref.campaignName) { const c = camps.find((x) => ok(x) && norm(x.campaignName) === norm(ref.campaignName)); if (c) return c; }
    return null;
  };
  const unmatched = { uploads: [], events: [], store: [] };
  for (const u of uploads) {
    const ref = { [u.ref]: u.refValue };
    const c = find(ref, { platform: u.platform, adAccountId: u.adAccountId });
    if (c) c._up.push(u); else unmatched.uploads.push(u);
  }
  for (const e of events) { const c = find(e.ref, { platform: e.ref.platform }); if (c) c._ev.push(e); else unmatched.events.push(e); }
  for (const s of store) { const c = find({ utmCampaign: s.campaign, campaignName: s.campaign }, {}); if (c) c._st.push(s); else unmatched.store.push(s); }
  for (const m of eventMetrics) { const c = find(m.ref || {}, { platform: m.ref?.platform }); if (c) c._em[m.metric] = (c._em[m.metric] || 0) + (Number(m.count) || 0); }
  const margin = settings.profitPercent;
  const cpo = settings.costPerOrder ?? 0;
  const rows = camps.map((c) => {
    let source = null, sales = 0, revenue = {}, leads = 0, qualifiedLeads = 0, productCost = null, gross = null; const extra = {};
    if (c._up.length) {
      source = 'uploads';
      for (const u of c._up) {
        const cur = u.currency || c.spendCurrency || '';
        sales += u.values.sales || 0; leads += u.values.leads || 0; qualifiedLeads += u.values.qualified_leads || 0;
        if (u.values.revenue != null) revenue[cur] = (revenue[cur] || 0) + u.values.revenue;
        if (u.values.product_cost != null) productCost = (productCost || 0) + u.values.product_cost;
        if (u.values.gross_profit != null) gross = (gross || 0) + u.values.gross_profit;
        for (const [k, v] of Object.entries(u.values)) if (!['sales', 'revenue', 'leads', 'qualified_leads', 'product_cost', 'gross_profit'].includes(k)) extra[k] = (extra[k] || 0) + v;
      }
    } else if (c._ev.length) {
      source = 'events';
      for (const e of c._ev) { sales += e.sales; leads += e.leads; qualifiedLeads += e.qualifiedLeads; for (const [cur, v] of Object.entries(e.revenue)) revenue[cur] = (revenue[cur] || 0) + v; }
    } else if (c._st.length) {
      source = 'store';
      for (const s of c._st) { sales += s.orders || 0; for (const [cur, v] of Object.entries(s.revenue || {})) revenue[cur] = (revenue[cur] || 0) + v; }
    }
    for (const [k, v] of Object.entries(c._em)) extra[k] = (extra[k] || 0) + v;
    const cur = c.spendCurrency;
    const curs = Object.keys(revenue);
    const sameCur = !cur || !curs.length || (curs.length === 1 && curs[0] === cur);
    const rev = cur && revenue[cur] != null ? revenue[cur] : (curs.length === 1 ? revenue[curs[0]] : null);
    const m = settings.campaignMargins?.[norm(c.campaignId)] ?? settings.campaignMargins?.[norm(c.utm)] ?? settings.campaignMargins?.[norm(c.campaignName)] ?? margin;
    let profit = null, why = null;
    if (!source) why = 'no sales matched this campaign';
    else if (!sameCur) why = `spend is in ${cur} and revenue in ${curs.join(' + ')}; currencies are never converted, so profit is not computed`;
    else if (gross != null) profit = gross - sales * cpo;
    else if (productCost != null && rev != null) profit = rev - productCost - sales * cpo;
    else if (m != null && rev != null) profit = rev * m / 100 - sales * cpo;
    else if (rev != null) why = 'no margin is set (profitPercent), so revenue is shown without profit';
    const out = {
      platform: c.platform, platformLabel: c.platformLabel, adAccountId: c.adAccountId, campaignId: c.campaignId, campaignName: c.campaignName, status: c.status,
      currency: cur, spend: r2(c.spend), ...(c.impressions != null ? { impressions: c.impressions } : {}), ...(c.clicks != null ? { clicks: c.clicks } : {}), revenueSource: source, sales: r2(sales), leads: r2(leads), qualifiedLeads: r2(qualifiedLeads),
      revenue: Object.fromEntries(Object.entries(revenue).map(([k, v]) => [k, r2(v)])),
      profitPercent: source && m != null && gross == null && productCost == null ? m : null, costPerOrder: settings.profitPercent != null ? cpo : null,
      profit: r2(profit), poas: profit != null && c.spend > 0 ? r2(profit / c.spend) : null, profitAfterAds: profit != null ? r2(profit - c.spend) : null,
      roas: rev != null && sameCur && c.spend > 0 ? r2(rev / c.spend) : null, costPerSale: sales > 0 && c.spend > 0 ? r2(c.spend / sales) : null,
      platformReported: c.platformReported, ...(Object.keys(extra).length ? { metrics: Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, r2(v)])) } : {}),
      ...(why ? { why } : {}),
    };
    return out;
  });
  rows.sort((a, b) => (b.spend || 0) - (a.spend || 0));
  const totals = {};
  for (const r of rows) {
    const k = r.currency || '(no currency)';
    const t = totals[k] || (totals[k] = { currency: r.currency, spend: 0, revenue: 0, profit: 0, profitAfterAds: 0, sales: 0, campaigns: 0, campaignsWithProfit: 0 });
    t.spend += r.spend || 0; t.sales += r.sales || 0; t.campaigns++;
    if (r.currency && r.revenue[r.currency] != null) t.revenue += r.revenue[r.currency];
    if (r.profit != null) { t.profit += r.profit; t.profitAfterAds += r.profitAfterAds; t.campaignsWithProfit++; }
  }
  for (const t of Object.values(totals)) { for (const k of ['spend', 'revenue', 'profit', 'profitAfterAds', 'sales']) t[k] = r2(t[k]); t.poas = t.spend > 0 && t.campaignsWithProfit ? r2(t.profit / t.spend) : null; t.roas = t.spend > 0 && t.revenue ? r2(t.revenue / t.spend) : null; }
  return { rows, totals: Object.values(totals), unmatched: { uploads: unmatched.uploads.length, events: unmatched.events.length, store: unmatched.store.length,
    examples: [...unmatched.uploads.slice(0, 3).map((u) => `upload ${u.ref}=${u.refValue} on ${u.date}`), ...unmatched.events.slice(0, 3).map((e) => `events for ${e.ref.campaignId || e.ref.utmCampaign || e.ref.campaignName}`), ...unmatched.store.slice(0, 3).map((s) => `orders tagged utm_campaign=${s.campaign}`)] } };
}

/** One line per campaign, for an agent or a log. Money per currency, never added across currencies. */
export function profitReportText(d) {
  const m = (v, c) => (v == null ? '—' : `${Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${c || ''}`.trim());
  const lines = [d.note || ''];
  for (const t of d.totals || []) lines.push(`Total ${t.currency || ''}: spend ${m(t.spend, t.currency)}, revenue ${m(t.revenue, t.currency)}, profit ${m(t.profit, t.currency)}${t.poas != null ? `, POAS ${t.poas}` : ''}${t.profitAfterAds != null ? `, after ads ${m(t.profitAfterAds, t.currency)}` : ''}.`);
  for (const r of (d.rows || []).slice(0, 25)) {
    lines.push(`• ${r.platformLabel} · ${r.campaignName || r.campaignId}: spend ${m(r.spend, r.currency)}, ${r.sales} sale(s)${r.revenueSource ? ` (from ${r.revenueSource})` : ''}, revenue ${Object.entries(r.revenue).map(([c, v]) => m(v, c)).join(' + ') || '—'}, profit ${m(r.profit, r.currency)}${r.poas != null ? `, POAS ${r.poas}` : ''}${r.why ? ` (${r.why})` : ''}${r.formulas && Object.values(r.formulas).some((x) => x != null) ? `; ${Object.entries(r.formulas).filter(([, x]) => x != null).map(([k, x]) => `${k} ${x}`).join(', ')}` : ''}`);
  }
  if ((d.rows || []).length > 25) lines.push(`…and ${d.rows.length - 25} more campaign(s) in rows.`);
  return lines.filter(Boolean).join('\n');
}

export const PROFIT_DEFAULT_RESULT_EVENTS = Object.freeze(['Purchase', 'Lead', 'QualifiedLead']);
export const PROFIT_METRIC_KINDS = Object.freeze(['count', 'money', 'percent', 'ratio']);
export const PROFIT_BASE_VARS = Object.freeze(['spend', 'impressions', 'clicks', 'sales', 'revenue', 'leads', 'qualified_leads', 'profit', 'product_cost', 'gross_profit']);
export const PROFIT_BUILTIN_FORMULAS = Object.freeze({
  cac_percent: { label: 'Ad spend as % of revenue', kind: 'percent', formula: 'spend / revenue * 100' },
  cost_per_sale: { label: 'Cost per sale', kind: 'money', formula: 'spend / sales' },
  cost_per_qualified_lead: { label: 'Cost per qualified lead', kind: 'money', formula: 'spend / qualified_leads' },
  lead_to_sale: { label: 'Lead to sale rate', kind: 'ratio', formula: 'sales / leads' },
  qualified_rate: { label: 'Qualified lead rate', kind: 'ratio', formula: 'qualified_leads / leads' },
});
const EVENT_NAME_RE = /^[A-Za-z][A-Za-z0-9_]{0,49}$/;
const FORMULA_MAX = 300;

/** Tokenise + parse a formula into an AST. Returns {ast, vars} or {error}. */
export function parseFormula(src) {
  const s = String(src ?? '').trim();
  if (!s) return { error: 'formula is empty.' };
  if (s.length > FORMULA_MAX) return { error: `A formula is at most ${FORMULA_MAX} characters.` };
  const toks = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if ('+-*/()'.includes(c)) { toks.push({ t: c }); i++; continue; }
    const num = /^(\d+(?:\.\d+)?|\.\d+)/.exec(s.slice(i)); if (num) { toks.push({ t: 'n', v: Number(num[1]) }); i += num[1].length; continue; }
    const id = /^[a-z][a-z0-9_]{0,39}/.exec(s.slice(i)); if (id) { toks.push({ t: 'v', v: id[0] }); i += id[0].length; continue; }
    return { error: `The formula has "${c}" at position ${i + 1}; it takes numbers, metric names (lowercase), + - * / and parentheses.` };
  }
  let p = 0; const vars = new Set(); let depth = 0;
  const peek = () => toks[p]; const eat = (t) => (toks[p] && toks[p].t === t ? toks[p++] : null);
  function primary() {
    if (eat('(')) { if (++depth > 20) throw new Error('nested too deeply'); const e = expr(); if (!eat(')')) throw new Error('a "(" is not closed'); depth--; return e; }
    if (eat('-')) return { op: 'neg', a: primary() };
    const k = peek(); if (!k) throw new Error('it ends too early');
    if (k.t === 'n') { p++; return { n: k.v }; }
    if (k.t === 'v') { p++; vars.add(k.v); return { v: k.v }; }
    throw new Error(`"${k.t}" is out of place`);
  }
  function term() { let a = primary(); for (;;) { const k = peek(); if (k && (k.t === '*' || k.t === '/')) { p++; a = { op: k.t, a, b: primary() }; } else return a; } }
  function expr() { let a = term(); for (;;) { const k = peek(); if (k && (k.t === '+' || k.t === '-')) { p++; a = { op: k.t, a, b: term() }; } else return a; } }
  try { const ast = expr(); if (p !== toks.length) throw new Error(`"${toks[p].t === 'n' || toks[p].t === 'v' ? toks[p].v : toks[p].t}" is out of place`); return { ast, vars: [...vars] }; }
  catch (e) { return { error: `The formula cannot be read: ${e.message}.` }; }
}
/** Evaluate a parsed AST over a value map. Missing variable, division by zero or a non-finite result → null. */
export function evalFormula(ast, vals = {}) {
  const ev = (n) => {
    if (n.n !== undefined) return n.n;
    if (n.v !== undefined) { const x = vals[n.v]; return x == null || !Number.isFinite(Number(x)) ? null : Number(x); }
    if (n.op === 'neg') { const a = ev(n.a); return a == null ? null : -a; }
    const a = ev(n.a), b = ev(n.b); if (a == null || b == null) return null;
    if (n.op === '+') return a + b; if (n.op === '-') return a - b; if (n.op === '*') return a * b;
    return b === 0 ? null : a / b;
  };
  const r = ev(ast);
  return r == null || !Number.isFinite(r) ? null : Math.round(r * 10000) / 10000;
}
/** Validate result events + custom metric definitions. */
export function resultSettingsCheck(input = {}, prior = {}) {
  const next = { ...prior };
  if (input.resultEvents !== undefined) {
    if (input.resultEvents === null) delete next.resultEvents;
    else {
      const list = (Array.isArray(input.resultEvents) ? input.resultEvents : String(input.resultEvents).split(',')).map((s) => String(s).trim()).filter(Boolean);
      if (!list.length) return fail('resultEvents needs at least one event name (or null for the default Purchase, Lead, QualifiedLead).');
      if (list.length > 30) return fail('At most 30 result events.');
      const bad = list.filter((s) => !EVENT_NAME_RE.test(s)); if (bad.length) return fail(`Event names are letters, digits and _ (up to 50): ${bad.slice(0, 3).join(', ')}.`);
      next.resultEvents = [...new Set(list)];
    }
  }
  if (input.metrics !== undefined) {
    if (input.metrics === null) { next.metrics = {}; return { settings: next }; }
    if (typeof input.metrics !== 'object' || Array.isArray(input.metrics)) return fail('metrics is an object: {"<key>": {label, kind, currency?, formula?}} (null removes one).');
    const m = { ...(next.metrics || {}) };
    for (const [k, v] of Object.entries(input.metrics).slice(0, 100)) {
      const key = String(k).trim();
      if (!PROFIT_METRIC_RE.test(key)) return fail(`"${k}" is not a metric key: lowercase letters, digits and _ (up to 40), starting with a letter.`);
      if (v === null) { delete m[key]; continue; }
      if (typeof v !== 'object' || Array.isArray(v)) return fail(`metrics["${key}"] is {label, kind, currency?, formula?}.`);
      const d = { ...(m[key] || {}) };
      if (v.label !== undefined) { const l = String(v.label ?? '').trim().slice(0, 80); if (l) d.label = l; else delete d.label; }
      if (v.kind !== undefined) { const kd = String(v.kind).trim().toLowerCase(); if (!PROFIT_METRIC_KINDS.includes(kd)) return fail(`kind is ${PROFIT_METRIC_KINDS.join(', ')}.`); d.kind = kd; }
      if (v.currency !== undefined) { const c = String(v.currency ?? '').trim().toUpperCase(); if (c && !/^[A-Z]{3}$/.test(c)) return fail('currency is a 3-letter code such as USD.'); if (c) d.currency = c; else delete d.currency; }
      if (d.kind === 'money' && !d.currency && !(v.formula || d.formula)) return fail(`metrics["${key}"] is money, so it needs its currency.`);
      if (v.formula !== undefined) {
        if (v.formula === null || String(v.formula).trim() === '') delete d.formula;
        else {
          if (PROFIT_BASE_VARS.includes(key)) return fail(`"${key}" is a built-in number and cannot be redefined as a formula; pick another key.`);
          const f = parseFormula(v.formula); if (f.error) return fail(`metrics["${key}"]: ${f.error}`);
          if (f.vars.includes(key)) return fail(`metrics["${key}"] cannot refer to itself.`);
          d.formula = String(v.formula).trim();
        }
      }
      m[key] = d;
    }
    const err = formulaCycle(m); if (err) return fail(err);
    next.metrics = m;
  }
  return { settings: next };
}
function formulaCycle(m) {
  const deps = Object.fromEntries(Object.entries(m).filter(([, d]) => d.formula).map(([k, d]) => [k, parseFormula(d.formula).vars || []]));
  const seen = {}, stack = {};
  const visit = (k) => { if (stack[k]) return k; if (seen[k]) return null; seen[k] = stack[k] = true; for (const x of deps[k] || []) { if (deps[x]) { const c = visit(x); if (c) return c; } } stack[k] = false; return null; };
  for (const k of Object.keys(deps)) { const c = visit(k); if (c) return `The formulas refer to each other in a loop (through "${c}").`; }
  return null;
}
export const resultEventsOf = (settings = {}) => (Array.isArray(settings.resultEvents) && settings.resultEvents.length ? settings.resultEvents : [...PROFIT_DEFAULT_RESULT_EVENTS]);
/** Every formula that applies: built-ins (overridable by a custom definition of the same key) then the brand's own. */
export function formulasOf(settings = {}) {
  const out = {};
  for (const [k, d] of Object.entries(PROFIT_BUILTIN_FORMULAS)) out[k] = { ...d, builtIn: true };
  for (const [k, d] of Object.entries(settings.metrics || {})) if (d.formula) out[k] = { label: d.label || k, kind: d.kind || 'ratio', ...(d.currency ? { currency: d.currency } : {}), formula: d.formula, builtIn: false };
  return out;
}
/** The values one profit row offers a formula. */
export function rowVars(row) {
  const rev = row.currency && row.revenue ? row.revenue[row.currency] : (row.revenue ? Object.values(row.revenue)[0] : null);
  return { spend: row.spend, impressions: row.impressions ?? null, clicks: row.clicks ?? null, sales: row.sales, revenue: rev ?? null, leads: row.leads, qualified_leads: row.qualifiedLeads, profit: row.profit, ...(row.metrics || {}) };
}
/** Add `formulas: {key: value|null}` to each row, evaluating formula-on-formula in dependency order. */
export function applyFormulas(rows, settings = {}) {
  const fs = formulasOf(settings); const parsed = Object.fromEntries(Object.entries(fs).map(([k, d]) => [k, parseFormula(d.formula)]));
  return rows.map((r) => {
    const vals = rowVars(r); const out = {};
    const get = (k, depth = 0) => { if (k in out) return out[k]; if (depth > 20 || !parsed[k] || parsed[k].error) return null; for (const v of parsed[k].vars) if (parsed[v] && !(v in vals)) vals[v] = get(v, depth + 1); out[k] = evalFormula(parsed[k].ast, vals); return out[k]; };
    for (const k of Object.keys(parsed)) get(k);
    return { ...r, formulas: out };
  });
}
