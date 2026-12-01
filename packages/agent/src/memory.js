
import { randomBytes } from 'node:crypto';
import { createJsonStore } from './store.js';

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function createMemory({ dir, store, key = 'memory', max = 200 } = {}) {
  const db = store || createJsonStore({ dir });
  return {
    async list() { return (await db.get(key, [])) || []; },
    async add(text, { tags = [] } = {}) {
      const t = clip(text, 600);
      if (!t) throw new Error('Nothing to remember.');
      const note = { id: `mem_${randomBytes(4).toString('hex')}`, text: t, tags: (Array.isArray(tags) ? tags : []).map((x) => clip(x, 30)).filter(Boolean), at: new Date().toISOString() };
      await db.update(key, (cur) => {
        const list = (cur || []).filter((n) => n.text.toLowerCase() !== t.toLowerCase());
        return [note, ...list].slice(0, max);
      }, []);
      return note;
    },
    async remove(id) {
      let removed = false;
      await db.update(key, (cur) => (cur || []).filter((n) => { const hit = n.id === id; removed ||= hit; return !hit; }), []);
      return removed;
    },
    /** The block that rides in the system prompt. */
    async promptBlock({ maxNotes = 30, maxChars = 4000 } = {}) {
      const notes = (await this.list()).slice(0, maxNotes);
      if (!notes.length) return '';
      let out = '';
      for (const n of notes) {
        const line = `- ${n.text}${n.tags.length ? ` [${n.tags.join(', ')}]` : ''}\n`;
        if (out.length + line.length > maxChars) break;
        out += line;
      }
      return `WHAT YOU REMEMBER ABOUT THIS BRAND (from earlier conversations):\n${out}`;
    },
  };
}

export function memoryTools(memory) {
  return [
    {
      name: 'remember', group: 'agent', core: true,
      description: 'Save a durable note about the brand (a preference, a decision, a claim to never make) so every later conversation knows it.',
      inputSchema: { type: 'object', properties: { text: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } } }, required: ['text'], additionalProperties: false },
      annotations: { readOnlyHint: false },
      gate: () => null,
      run: (a) => memory.add(a.text, { tags: a.tags }),
    },
    {
      name: 'list_memory', group: 'agent',
      description: 'List the notes saved about the brand.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      run: () => memory.list(),
    },
    {
      name: 'forget', group: 'agent',
      description: 'Remove one saved note by id (from list_memory).',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
      annotations: { readOnlyHint: false },
      gate: () => null,
      run: async (a) => ({ removed: await memory.remove(a.id) }),
    },
  ];
}
