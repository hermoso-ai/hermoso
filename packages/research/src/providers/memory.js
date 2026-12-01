
import { defineProvider } from '../provider.js';

const has = (hay, needle) => String(hay || '').toLowerCase().includes(String(needle || '').toLowerCase());

export function memoryProvider({ ads = {}, advertisers = {}, pageSize = 30 } = {}) {
  const page = (rows, cursor, limit) => {
    const size = Math.max(1, Math.min(pageSize, Number(limit) || pageSize));
    const start = Number(cursor) || 0;
    const slice = rows.slice(start, start + size);
    return { ads: slice, cursor: start + size < rows.length ? String(start + size) : null };
  };
  const textOf = (r) => [r.advertiser, r.headline, r.body].join(' ');
  return defineProvider({
    id: 'memory',
    platforms: Object.keys(ads).length ? Object.keys(ads) : ['meta', 'google', 'linkedin'],
    async searchAds({ platform, query, cursor, limit }) {
      return page((ads[platform] || []).filter((r) => has(textOf(r), query)), cursor, limit);
    },
    async companyAds({ platform, pageId, company, domain, cursor, limit }) {
      const rows = (ads[platform] || []).filter((r) =>
        (pageId && String(r.advertiserId) === String(pageId))
        || (company && has(r.advertiser, company))
        || (domain && (has(r.domain, domain) || has(r.link, domain))));
      return page(rows, cursor, limit);
    },
    async findAdvertisers({ platform, query }) {
      return { advertisers: (advertisers[platform] || []).filter((a) => has(a.name, query) || has(a.instagram, query)) };
    },
  });
}
