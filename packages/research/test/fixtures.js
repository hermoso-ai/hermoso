export const NOW = Date.parse('2026-06-30T00:00:00Z');

export const META = [
  { id: '1', advertiserId: '100', advertiser: 'Northwind Coffee', active: true, startDate: '2026-03-01', platforms: ['FACEBOOK', 'INSTAGRAM'],
    body: 'Tired by 3pm? One cup fixes that.', headline: 'Cold brew concentrate', cta: 'Shop now', link: 'https://northwind.example/cold-brew',
    media: [{ type: 'image', url: 'https://cdn-a.example/v/t1/abc123.jpg?x=1' }] },
  { id: '2', advertiserId: '100', advertiser: 'Northwind Coffee', active: true, startDate: '2026-05-01',
    body: 'Tired by 3pm? One cup fixes that.', headline: 'Cold brew concentrate', media: [{ type: 'image', url: 'https://cdn-b.example/other/abc123.jpg' }] },
  { id: '3', advertiserId: '100', advertiser: 'Northwind Coffee', active: true, startDate: '2026-06-20',
    body: 'Tired by 3pm? One cup fixes that.', headline: 'Cold brew concentrate', media: [{ type: 'video', url: 'https://cdn-a.example/v/zzz.mp4', poster: 'https://cdn-a.example/p.jpg' }] },
  { id: '4', advertiserId: '100', advertiser: 'Northwind Coffee', active: false, startDate: '2026-01-01', endDate: '2026-01-20',
    body: 'Shop {{product.name}} from {{product.brand}}',
    media: [{ type: 'image', url: 'https://cdn-a.example/c1.jpg', headline: 'Night Roast', body: 'Dark and smooth' }, { type: 'image', url: 'https://cdn-a.example/c2.jpg', headline: '{{product.name}}' }] },
  { id: '9', advertiserId: '900', advertiser: 'Northwind Coffee Fans', active: true, startDate: '2026-06-01', body: 'Fan page post' },
];

export const META_PAGES = [
  { id: '900', name: 'Northwind Coffee Fans', instagram: 'northwindfans', likes: 900000 },
  { id: '100', name: 'Northwind Coffee', instagram: 'northwindcoffee', likes: 12000 },
];

export const GOOGLE = [
  { id: 'CR1', advertiserId: 'AR01234567890', advertiser: 'AR01234567890', domain: 'northwind.example', format: 'IMAGE', url: 'https://adstransparency.google.com/x',
    media: [{ type: 'image', url: 'https://g.example/1.png' }], startDate: '2026-02-01', endDate: '2026-06-29' },
];

export const LINKEDIN = [
  { id: '11', advertiser: 'Northwind Coffee Inc', headline: 'Office coffee, solved', body: 'Cold brew for teams', link: 'https://northwind.example/teams', startDate: '2026-04-01' },
  { id: '12', advertiser: 'Northwind Coffee Machines', headline: 'Espresso rigs', body: 'Lease one', link: 'https://machines.example', startDate: '2026-04-01' },
];

export const HOME_HTML = '<html><head><title>Northwind Coffee</title><meta name="description" content="Cold brew for slow mornings"></head><body><a href="https://instagram.com/northwindcoffee/">IG</a> Coffee.</body></html>';

/** A fake text provider that answers by schema. */
export function fakeText(answers) {
  const calls = [];
  return {
    calls,
    capabilities: {},
    async complete(req) {
      calls.push(req);
      const key = Object.keys(req.schema?.properties || {}).join(',');
      const a = answers[key];
      if (!a) throw new Error('no fake answer for ' + key);
      return { text: JSON.stringify(typeof a === 'function' ? a(req) : a), usage: { input: 10, output: 10 } };
    },
  };
}

/**
 * A fake fetch for @hermoso/core's hosted client: answers POST /v1/tools/{name} from `answers[name](args)` the way the
 * hosted API does ({ object: 'tool_result', tool, text, data }), and records every request.
 */
export function fakeHostedFetch(answers) {
  const requests = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : undefined;
    requests.push({ method: init.method, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: init.headers, body });
    const m = /^\/v1\/tools\/([a-z_]+)$/.exec(u.pathname);
    const answer = m && answers[m[1]];
    if (init.method !== 'POST' || !answer) {
      return new Response(JSON.stringify({ error: { type: 'invalid_request_error', code: 'not_found', message: `No route ${u.pathname}` } }), { status: 404, headers: { 'content-type': 'application/json' } });
    }
    const data = answer(body || {});
    return new Response(JSON.stringify({ object: 'tool_result', tool: m[1], text: 'ok', data }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, requests };
}
