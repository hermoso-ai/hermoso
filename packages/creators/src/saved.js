import { hooks } from '@hermoso/core';
import { s, memoryStore, keyedMutex, CreatorsError } from './util.js';
import { creatorKey, creatorProfileUrl, creatorRecord, normalizeCreator } from './search.js';
import { isOptedOut, filterOptedOut } from './optout.js';

export const SAVED_KEY = 'creators.saved.v1';
export const SAVED_LIMITS = Object.freeze({ rows: 5000, noteMax: 4000, tags: 20, tagMax: 40, listMax: 500 });

/** A tag as stored: lowercase, trimmed, letters/digits/spaces/-/_ only, ≤ 40 chars. */
export function normTag(t) {
  const v = s(t).toLowerCase().replace(/^#/, '').replace(/[^\p{L}\p{N} _-]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, SAVED_LIMITS.tagMax);
  return v;
}
export function normTags(list) {
  const out = [];
  for (const t of Array.isArray(list) ? list : String(list || '').split(',')) { const v = normTag(t); if (v && !out.includes(v)) out.push(v); }
  if (out.length > SAVED_LIMITS.tags) throw new CreatorsError(`At most ${SAVED_LIMITS.tags} tags per creator.`, { code: 'too_many_tags' });
  return out;
}

/** Merge a fresh search row into a saved row: new numbers win, the brand's own notes/tags/status stay. */
export function mergeSaved(prev, fresh, now = Date.now()) {
  const base = prev ? { ...prev } : {};
  const rec = creatorRecord(fresh, fresh.niche ?? prev?.niche ?? '', now);
  for (const [k, v] of Object.entries(rec)) if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) base[k] = v;
  base.savedAt = prev?.savedAt || rec.savedAt;
  base.updatedAt = new Date(now).toISOString();
  base.notes = prev?.notes || '';
  base.tags = prev?.tags || [];
  return base;
}

/**
 * @param {{ store?: object, workspace?: string, optOut: { read: () => Promise<object> }, now?: () => number }} opts
 *   `optOut` is required: saving and listing both honour the opt-out list, fail-closed.
 */
export function createSavedCreators({ store = memoryStore(), workspace = 'default', optOut, now = () => Date.now() } = {}) {
  if (!optOut || typeof optOut.read !== 'function') throw new CreatorsError('createSavedCreators needs the creator opt-out list (optOut).', { code: 'optout_missing', status: 500 });
  const key = `${SAVED_KEY}:${workspace}`;
  const lock = keyedMutex();
  const readAll = async () => { const v = await store.get(key); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
  const mutate = (fn) => lock(key, async () => { const rows = await readAll(); const out = await fn(rows); await store.set(key, rows); return out; });
  const find = (rows, ref) => {
    if (ref && typeof ref === 'object') return rows[creatorKey(ref.platform, ref.handle)] ? creatorKey(ref.platform, ref.handle) : null;
    const r = s(ref).toLowerCase();
    if (rows[r]) return r;
    const byId = Object.keys(rows).find((k) => rows[k].id === s(ref));
    return byId || null;
  };

  return {
    /** Save (or refresh) a creator. `c` is any search row or CreatorProfile; `notes` / `tags` are optional. */
    async save(c, { notes, tags, niche } = {}) {
      const row = normalizeCreator(c);
      if (!row) throw new CreatorsError('A creator needs a platform and a handle to be saved.', { code: 'bad_input' });
      const list = await optOut.read();
      if (isOptedOut(list, { ...row, email: row.email })) throw new CreatorsError('This creator asked not to be included in creator search, so they cannot be saved.', { code: 'opted_out', status: 409 });
      const out = await mutate(async (rows) => {
        const prev = rows[row.key];
        if (!prev && Object.keys(rows).length >= SAVED_LIMITS.rows) throw new CreatorsError(`The saved list holds at most ${SAVED_LIMITS.rows} creators.`, { code: 'full', status: 409 });
        const next = mergeSaved(prev, { ...row, niche: niche ?? c.niche }, now());
        next.id = prev?.id || `sc_${row.key.replace(/[^a-z0-9]+/g, '_')}`;
        next.profileUrl = next.profileUrl || creatorProfileUrl(row.platform, row.handle);
        if (notes != null) next.notes = s(notes).slice(0, SAVED_LIMITS.noteMax);
        if (tags != null) next.tags = normTags(tags);
        rows[row.key] = next;
        return { creator: next, created: !prev };
      });
      await hooks.audit.record({ type: out.created ? 'creators.saved.add' : 'creators.saved.refresh', workspace, key: row.key });
      return out;
    },
    /** Change a saved creator's notes, tags or status (any label the brand uses: "contacted", "shortlist" …). */
    async update(ref, { notes, tags, addTags, removeTags, status } = {}) {
      const out = await mutate(async (rows) => {
        const k = find(rows, ref);
        if (!k) throw new CreatorsError('No saved creator matches that.', { code: 'not_found', status: 404 });
        const r = rows[k];
        if (notes != null) r.notes = s(notes).slice(0, SAVED_LIMITS.noteMax);
        if (tags != null) r.tags = normTags(tags);
        if (addTags != null) r.tags = normTags([...(r.tags || []), ...normTags(addTags)]);
        if (removeTags != null) { const drop = new Set(normTags(removeTags)); r.tags = (r.tags || []).filter((t) => !drop.has(t)); }
        if (status !== undefined) r.status = status == null ? null : s(status).toLowerCase().slice(0, 40) || null;
        r.updatedAt = new Date(now()).toISOString();
        return { creator: { ...r } };
      });
      await hooks.audit.record({ type: 'creators.saved.update', workspace, key: out.creator.key });
      return out;
    },
    /** Remove a saved creator. Returns `{ deleted: boolean }`. */
    async delete(ref) {
      const out = await mutate(async (rows) => { const k = find(rows, ref); if (!k) return { deleted: false }; delete rows[k]; return { deleted: true, key: k }; });
      if (out.deleted) await hooks.audit.record({ type: 'creators.saved.delete', workspace, key: out.key });
      return { deleted: out.deleted };
    },
    /** One saved creator, or null (also null when the creator has since opted out). */
    async get(ref) {
      const rows = await readAll(); const k = find(rows, ref); if (!k) return null;
      const list = await optOut.read();
      return isOptedOut(list, rows[k]) ? null : rows[k];
    },
    /**
     * The saved list, newest first. Filters: `tag` (one) or `tags` (all of), `platform`, `status`, `q` (handle, name,
     * notes, niche). Opted-out creators are never returned.
     */
    async list({ tag, tags, platform, status, q, limit = SAVED_LIMITS.listMax } = {}) {
      const rows = Object.values(await readAll());
      const list = await optOut.read();
      const want = normTags([...(tag ? [tag] : []), ...(Array.isArray(tags) ? tags : tags ? [tags] : [])]);
      const needle = s(q).toLowerCase();
      const kept = filterOptedOut(list, rows).kept
        .filter((r) => !platform || r.platform === s(platform).toLowerCase())
        .filter((r) => !status || r.status === s(status).toLowerCase())
        .filter((r) => want.every((t) => (r.tags || []).includes(t)))
        .filter((r) => !needle || [r.handle, r.name, r.notes, r.niche].some((x) => s(x).toLowerCase().includes(needle)))
        .sort((a, b) => String(b.updatedAt || b.savedAt).localeCompare(String(a.updatedAt || a.savedAt)));
      return kept.slice(0, Math.max(1, Math.min(SAVED_LIMITS.listMax, Number(limit) || SAVED_LIMITS.listMax)));
    },
    /** Every tag in use, with counts. */
    async tags() {
      const counts = {};
      for (const r of Object.values(await readAll())) for (const t of r.tags || []) counts[t] = (counts[t] || 0) + 1;
      return Object.entries(counts).map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
    },
  };
}
