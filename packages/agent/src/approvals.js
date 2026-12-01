
import { createHash, randomBytes } from 'node:crypto';

const stable = (v) => {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
};
export const payloadHash = (tool, input) => createHash('sha256').update(`${tool}\n${stable(input)}`).digest('hex');

export function createApprovals({ ttlMs = 15 * 60_000, now = () => Date.now() } = {}) {
  const byToken = new Map();

  function sweep() {
    const t = now();
    for (const [k, a] of byToken) if (a.expiresAt <= t) byToken.delete(k);
  }

  return {
    /** Record a pending action and return the card the host shows. */
    propose({ sessionId, tool, input, kind, summary }) {
      sweep();
      const token = randomBytes(18).toString('base64url');
      const action = {
        id: `act_${randomBytes(6).toString('hex')}`,
        token,
        sessionId: sessionId || null,
        tool,
        input: structuredClone(input ?? {}),
        kind,
        summary,
        hash: payloadHash(tool, input ?? {}),
        createdAt: now(),
        expiresAt: now() + ttlMs,
      };
      byToken.set(token, action);
      return card(action);
    },

    /** Redeem a token. Throws a sentence a host can show when it cannot be used. */
    take(token, { sessionId } = {}) {
      sweep();
      const a = byToken.get(String(token || ''));
      if (!a) throw new Error('This approval has expired or was already used. Ask the agent again.');
      if (a.sessionId && sessionId && a.sessionId !== sessionId) throw new Error('This approval belongs to a different conversation.');
      if (payloadHash(a.tool, a.input) !== a.hash) throw new Error('This approval no longer matches what was shown.');
      byToken.delete(a.token);
      return a;
    },

    /** Drop a pending action without running it. */
    reject(token) { return byToken.delete(String(token || '')); },

    pending(sessionId) {
      sweep();
      return [...byToken.values()].filter((a) => !sessionId || a.sessionId === sessionId).map(card);
    },
  };
}

function card(a) {
  return { id: a.id, token: a.token, tool: a.tool, kind: a.kind, summary: a.summary, input: structuredClone(a.input), expiresAt: new Date(a.expiresAt).toISOString() };
}
