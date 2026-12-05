import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MAIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'main.js');

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer(); s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/** Start the server, wait until it says it is listening, stop it, and answer everything it printed. */
async function boot(dataDir, extraEnv = {}) {
  const env = { ...process.env, PORT: String(await freePort()), HOST: '127.0.0.1', HERMOSO_DATA_DIR: dataDir, LAUNCH_BUILDER: 'off', WORKER_INTERVAL_MS: '0', ...extraEnv };
  if (!('HERMOSO_SERVER_TOKEN' in extraEnv)) delete env.HERMOSO_SERVER_TOKEN;
  delete env.MCP_TOKEN;
  const child = spawn(process.execPath, [MAIN], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const deadline = Date.now() + 60_000;
  while (!/Hermoso on http/.test(out)) {
    if (child.exitCode != null) throw new Error(`the server exited before it was listening:\n${out}`);
    if (Date.now() > deadline) { child.kill('SIGKILL'); throw new Error(`the server did not start in 60s:\n${out}`); }
    await new Promise((r) => setTimeout(r, 100));
  }
  await new Promise((r) => setTimeout(r, 300));
  child.kill('SIGTERM');
  await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
  if (child.exitCode == null) child.kill('SIGKILL');
  return out;
}

const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), 'hermoso-token-print-'));

test('a generated token is saved, and the logs show only its first characters and the file, on first start and after', async () => {
  const dir = await tmp();
  try {
    const first = await boot(dir);
    const file = path.join(dir, 'server-token');
    const token = (await fsp.readFile(file, 'utf8')).trim();
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.ok(!first.includes(token), 'the whole token is in the first start\'s output');
    assert.ok(first.includes(`${token.slice(0, 4)}…`), 'the first start shows the token\'s first characters');
    assert.ok(first.includes(file), 'the first start names the file to read the token from');
    assert.equal((await fsp.stat(file)).mode & 0o777, 0o600);

    const again = await boot(dir);
    assert.ok(!again.includes(token), 'the whole token is in a later start\'s output');
    assert.ok(again.includes(`${token.slice(0, 4)}…`) && again.includes(file));
  } finally { await fsp.rm(dir, { recursive: true, force: true }); }
});

test('a token set in HERMOSO_SERVER_TOKEN is never printed', async () => {
  const dir = await tmp();
  const token = crypto.randomBytes(24).toString('base64url');
  try {
    const out = await boot(dir, { HERMOSO_SERVER_TOKEN: token });
    assert.ok(!out.includes(token), 'the token from the environment is in the output');
    assert.ok(out.includes(`${token.slice(0, 4)}…`) && out.includes('HERMOSO_SERVER_TOKEN'));
  } finally { await fsp.rm(dir, { recursive: true, force: true }); }
});

test('only a token that could not be saved is printed whole, once, saying it changes on restart', async () => {
  const dir = await tmp();
  try {
    await fsp.mkdir(path.join(dir, 'server-token'));
    const out = await boot(dir);
    const m = /could not save it to .*changes when the server restarts: ([A-Za-z0-9_-]{43})/.exec(out);
    assert.ok(m, `the unsaved token is not shown with its warning:\n${out}`);
    assert.equal(out.split(m[1]).length - 1, 1, 'the unsaved token is printed more than once');
    assert.match(out, /Set HERMOSO_SERVER_TOKEN to keep one/);
  } finally { await fsp.rm(dir, { recursive: true, force: true }); }
});
