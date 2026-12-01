
import { randomBytes } from 'node:crypto';
import { publish, validatePost } from './publish.js';
import { channelCredentials } from './context.js';
import { getChannel, normalizeChannel } from './channels/index.js';
import { failureKind, retryableFailure, userError } from './errors.js';

export const JOB_TYPE = 'publish.scheduled';
export const MAX_ATTEMPTS = 3;
export const RETRY_BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000];
export const LEASE_MS = 15 * 60_000;
export const STATUSES = Object.freeze(['queued', 'running', 'published', 'partial', 'needs_check', 'failed', 'cancelled']);

const rowKey = (id) => `sched:post:${id}`;
const INDEX = 'sched:index';
const targetKey = (t) => `${normalizeChannel(t.channel)}:${t.accountRef ?? ''}`;

function parseRunAt(v, now) {
  if (v === undefined || v === null || v === '') return now;
  const t = typeof v === 'number' ? v : Date.parse(v);
  if (!Number.isFinite(t)) throw userError(`"${v}" is not a date and time. Use ISO 8601 with a timezone, e.g. 2026-12-24T09:00:00-05:00. Nothing was scheduled.`);
  return Math.max(t, now);
}

const POST_FIELDS = ['text', 'title', 'description', 'media', 'link', 'visibility', 'options', 'firstComment'];
const pickPost = (o = {}) => Object.fromEntries(POST_FIELDS.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const merged = (row, t) => ({ ...row.post, ...pickPost(t), options: { ...(row.post.options || {}), ...(t.options || {}) } });

async function validateTargets(ctx, accountId, post, targets) {
  if (!Array.isArray(targets) || !targets.length) throw userError('Pass at least one target channel. Nothing was scheduled.');
  const seen = new Set();
  for (const t of targets) {
    const k = targetKey(t);
    if (seen.has(k)) throw userError(`${t.channel}${t.accountRef ? ` (${t.accountRef})` : ''} is listed twice. Nothing was scheduled.`);
    seen.add(k);
    const ch = getChannel(t.channel);
    try {
      validatePost(ch.id, { ...post, ...pickPost(t), options: { ...(post.options || {}), ...(t.options || {}) } });
      await channelCredentials(ctx, accountId, ch.provider, t.accountRef);
    } catch (e) {
      e.message = `${ch.label}${t.accountRef ? ` (${t.accountRef})` : ''}: ${e.message.replace(/Nothing was published\.?/, 'Nothing was scheduled.')}`;
      throw e;
    }
  }
}

async function enqueue(ctx, row) {
  if (ctx.queue?.enqueue) await ctx.queue.enqueue({ type: JOB_TYPE, payload: { postId: row.id, rev: row.rev }, runAt: row.runAt, key: `${JOB_TYPE}:${row.id}:${row.rev}` });
}

function view(row) {
  if (!row) return null;
  const { lease, ...rest } = row;
  return { ...rest, runAt: new Date(row.runAt).toISOString(), targets: row.targets.map((t) => ({ ...t, result: row.results[targetKey(t)] || null })) };
}

/**
 * Schedule a post to one or more channels.
 * @param {object} p { accountId, runAt, targets: [{ channel, accountRef?, ...overrides }], text, title, media, link, visibility, options, firstComment }
 */
export async function schedulePost(ctx, p = {}) {
  const now = ctx.now();
  const runAt = parseRunAt(p.runAt, now);
  const post = pickPost(p);
  const targets = (p.targets || []).map((t) => (typeof t === 'string' ? { channel: normalizeChannel(t) } : { ...t, channel: normalizeChannel(t.channel) }));
  await validateTargets(ctx, p.accountId, post, targets);
  const id = randomBytes(9).toString('base64url');
  const row = { id, accountId: p.accountId ?? null, idemRoot: `sched:${id}`, rev: 1, runAt, status: 'queued', post, targets, results: {}, attempts: 0, createdAt: now, updatedAt: now };
  await ctx.kv.set(rowKey(id), row);
  await ctx.kv.update(INDEX, (ids) => [...(Array.isArray(ids) ? ids : []), id]);
  await enqueue(ctx, row);
  await ctx.hooks.audit.record({ type: 'schedule', accountId: p.accountId, id, channels: targets.map((t) => t.channel) });
  return view(row);
}

async function ownRow(ctx, accountId, id) {
  const row = await ctx.kv.get(rowKey(id));
  if (!row || (row.accountId ?? null) !== (accountId ?? null)) throw userError(`No scheduled post ${id} for this account.`, { status: 404 });
  return row;
}

export async function getScheduled(ctx, { accountId, id }) { return view(await ownRow(ctx, accountId, id)); }

/** Compact list; one post in full with getScheduled. */
export async function listScheduled(ctx, { accountId, status, limit = 100 } = {}) {
  const ids = (await ctx.kv.get(INDEX)) || [];
  const out = [];
  for (const id of ids.slice().reverse()) {
    const r = await ctx.kv.get(rowKey(id));
    if (!r || (r.accountId ?? null) !== (accountId ?? null)) continue;
    if (status && r.status !== status) continue;
    out.push({ id: r.id, status: r.status, runAt: new Date(r.runAt).toISOString(), channels: r.targets.map((t) => t.channel), text: String(r.post.text || r.post.title || '').slice(0, 80) });
    if (out.length >= limit) break;
  }
  return out;
}

async function mutateQueued(ctx, accountId, id, fn, verb) {
  await ownRow(ctx, accountId, id);
  let out;
  await ctx.kv.update(rowKey(id), (row) => {
    if (row.status !== 'queued') throw userError(`This post is ${row.status}, so it can no longer be ${verb}.`, { status: 409 });
    out = fn(row);
    row.updatedAt = ctx.now();
    return row;
  });
  return out;
}

export async function cancelScheduled(ctx, { accountId, id }) {
  await mutateQueued(ctx, accountId, id, (row) => { row.status = 'cancelled'; }, 'cancelled');
  return getScheduled(ctx, { accountId, id });
}

export async function reschedulePost(ctx, { accountId, id, runAt }) {
  const t = parseRunAt(runAt, ctx.now());
  await mutateQueued(ctx, accountId, id, (row) => { row.runAt = t; row.rev += 1; }, 'rescheduled');
  const row = await ctx.kv.get(rowKey(id));
  await enqueue(ctx, row);
  return view(row);
}

/** Change a queued post's content or targets. The idempotency root is kept. */
export async function editScheduled(ctx, { accountId, id, ...changes }) {
  const cur = await ownRow(ctx, accountId, id);
  const post = { ...cur.post, ...pickPost(changes) };
  const targets = changes.targets ? changes.targets.map((t) => (typeof t === 'string' ? { channel: normalizeChannel(t) } : { ...t, channel: normalizeChannel(t.channel) })) : cur.targets;
  await validateTargets(ctx, accountId, post, targets);
  const runAt = changes.runAt !== undefined ? parseRunAt(changes.runAt, ctx.now()) : null;
  await mutateQueued(ctx, accountId, id, (row) => { row.post = post; row.targets = targets; row.rev += 1; if (runAt) row.runAt = runAt; }, 'edited');
  const row = await ctx.kv.get(rowKey(id));
  await enqueue(ctx, row);
  return view(row);
}

/**
 * Retry a post that failed, partly published, or needs checking. Targets that published are never sent again.
 * Targets whose outcome is unknown are retried only with `allowDuplicate: true`, after you checked they are not live.
 */
export async function retryScheduled(ctx, { accountId, id, allowDuplicate = false }) {
  await ownRow(ctx, accountId, id);
  await ctx.kv.update(rowKey(id), (row) => {
    if (!['failed', 'partial', 'needs_check'].includes(row.status)) throw userError(`This post is ${row.status}; only failed, partial or needs_check posts can be retried.`, { status: 409 });
    for (const [k, r] of Object.entries(row.results)) {
      if (r.ok) continue;
      if (r.outcome === 'unknown') { if (allowDuplicate) row.results[k] = { ...r, allowDuplicate: true, cleared: true }; }
      else delete row.results[k];
    }
    row.status = 'queued';
    row.attempts = 0;
    row.runAt = ctx.now();
    row.rev += 1;
    row.updatedAt = ctx.now();
    return row;
  });
  const row = await ctx.kv.get(rowKey(id));
  await enqueue(ctx, row);
  return view(row);
}

/**
 * Run one scheduled post. Safe to call concurrently and repeatedly: the row is leased, and every target publishes
 * through its stable idempotency key.
 */
export async function runScheduledPost(ctx, id, { rev = null, workerId = 'worker' } = {}) {
  const now = ctx.now();
  let claimed = null;
  await ctx.kv.update(rowKey(id), (row) => {
    if (!row) return row;
    if (rev !== null && row.rev !== rev) return row;
    if (row.runAt > now) return row;
    if (row.status === 'running' && row.lease && row.lease.until > now) return row;
    if (row.status !== 'queued' && row.status !== 'running') return row;
    row.status = 'running';
    row.lease = { by: workerId, until: now + LEASE_MS };
    row.attempts += 1;
    claimed = JSON.parse(JSON.stringify(row));
    return row;
  });
  if (!claimed) return { skipped: true, row: view(await ctx.kv.get(rowKey(id))) };

  const row = claimed;
  for (const t of row.targets) {
    const k = targetKey(t);
    const prev = row.results[k];
    if (prev && (prev.ok || (prev.outcome === 'unknown' && !prev.allowDuplicate))) continue;
    let result;
    try {
      const r = await publish(ctx, {
        ...merged(row, t), accountId: row.accountId, channel: t.channel, accountRef: t.accountRef,
        idempotencyKey: `${row.idemRoot}:${k}`, allowDuplicate: prev?.allowDuplicate === true,
      });
      result = { ok: true, id: r.id ?? null, url: r.url ?? null, replayed: !!r.replayed, at: ctx.now(), ...(r.status ? { status: r.status } : {}), ...(r.firstComment ? { firstComment: r.firstComment } : {}), ...(r.notifyNote ? { note: r.notifyNote } : {}) };
    } catch (e) {
      const outcome = e.outcome || failureKind(e);
      result = { ok: false, outcome, error: String(e.message || e), code: e.code || null, retryable: outcome === 'failed' && (e.code === 'IN_FLIGHT' || retryableFailure(e)), at: ctx.now() };
    }
    row.results[k] = result;
    await ctx.kv.update(rowKey(id), (cur) => { if (cur) { cur.results[k] = result; cur.lease = { by: workerId, until: ctx.now() + LEASE_MS }; } return cur; });
  }

  const rs = row.targets.map((t) => row.results[targetKey(t)]);
  const okN = rs.filter((r) => r?.ok).length;
  const retry = rs.some((r) => r && !r.ok && r.outcome === 'failed' && r.retryable) && row.attempts < MAX_ATTEMPTS;
  const unknown = rs.some((r) => r && !r.ok && r.outcome === 'unknown');
  let status;
  if (okN === rs.length) status = 'published';
  else if (retry) status = 'queued';
  else if (unknown) status = 'needs_check';
  else status = okN ? 'partial' : 'failed';

  let final;
  await ctx.kv.update(rowKey(id), (cur) => {
    if (!cur) return cur;
    cur.status = status;
    delete cur.lease;
    cur.updatedAt = ctx.now();
    if (status === 'queued') {
      cur.runAt = ctx.now() + RETRY_BACKOFF_MS[Math.min(cur.attempts - 1, RETRY_BACKOFF_MS.length - 1)];
      cur.rev += 1;
    }
    final = cur;
    return cur;
  });
  if (status === 'queued') await enqueue(ctx, final);
  await ctx.hooks.audit.record({ type: 'schedule.run', accountId: row.accountId, id, status });
  return { skipped: false, row: view(final) };
}

/** Run every due post (for hosts without a job queue: call this from a timer). */
export async function runDue(ctx, { workerId = 'worker', limit = 50 } = {}) {
  const ids = (await ctx.kv.get(INDEX)) || [];
  const now = ctx.now();
  const ran = [];
  for (const id of ids) {
    if (ran.length >= limit) break;
    const r = await ctx.kv.get(rowKey(id));
    if (!r || r.runAt > now) continue;
    if (r.status === 'queued' || (r.status === 'running' && (!r.lease || r.lease.until <= now))) {
      const out = await runScheduledPost(ctx, id, { workerId });
      if (!out.skipped) ran.push(out.row);
    }
  }
  return ran;
}

/** Drain scheduled-post jobs from core's queue. Jobs whose rev is stale are completed without running. */
export async function workQueue(ctx, { workerId = 'worker', max = 20 } = {}) {
  if (!ctx.queue?.claim) throw new Error('No queue configured; call runDue() from a timer instead.');
  let n = 0;
  for (; n < max; n++) {
    const job = await ctx.queue.claim({ types: [JOB_TYPE], worker: workerId });
    if (!job) break;
    try {
      const out = await runScheduledPost(ctx, job.payload.postId, { rev: job.payload.rev, workerId });
      await ctx.queue.complete(job.id, { status: out.row?.status ?? null, skipped: out.skipped });
    } catch (e) {
      await ctx.queue.fail(job.id, String(e.message || e));
    }
  }
  return n;
}
