
import { createInterface } from 'node:readline/promises';
import { buildRoster, defaultDataDir } from './roster.js';
import { VERSION } from './transports.js';

const HELP = `hermoso-mcp ${VERSION} — open-source AI marketing agent and MCP server

Usage:
  hermoso-mcp mcp [--http] [--port N] [--host H] [--lean]   Serve MCP (stdio by default; --http for Streamable HTTP)
  hermoso-mcp chat [message]                                Talk to the agent (interactive when no message)
  hermoso-mcp tools [query]                                 List tools, or search them
  hermoso-mcp call <tool> [json] [--yes]                    Run one tool (--yes approves publishing, spending, deleting)
  hermoso-mcp brand [domain] [--describe "text"]            Show the brand profile, or draft it
  hermoso-mcp skills [name]                                 List skills, playbooks and employees, or read one
  hermoso-mcp connect [provider [json]] [--remove]          Store credentials for a channel or ad platform (encrypted on
                                                            this machine); with no provider, list what is stored
  hermoso-mcp access                                        List connector links and relay keys for the HTTP server
  hermoso-mcp access create [--name n] [--read-only]        Make a connector link (a URL with its own key) for claude.ai
         [--tools a,b] [--expires 30d]                      or ChatGPT; shown once
  hermoso-mcp access revoke <id>                            Revoke a connector link or relay key
  hermoso-mcp pair [--name n] [--read-only] [--tools a,b]   A one-time pairing code (10 minutes) for a hosted relay

Options:
  --data <dir>     where brand, memory and conversations are kept (default ~/.hermoso)
  --employee <n>   chat as an AI employee (see: hermoso-mcp skills)
  --account <id>   the workspace credentials belong to (default HERMOSO_ACCOUNT, else "default")
  -h, --help       show this help
  -v, --version    print the version

Models: HERMOSO_API_KEY uses the hosted Hermoso API (the default); or configure your own provider keys
through @hermoso/core. MCP over HTTP beyond localhost needs MCP_TOKEN.
Accounts: ad platforms also read their environment variables (META_ACCESS_TOKEN, ...: hermoso-mcp call list_ad_platforms).
Publishing channels read stored credentials: hermoso-mcp connect bluesky '{"identifier":"me.bsky.social","appPassword":"..."}'.`;

export function parseArgs(argv) {
  const flags = {}; const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') flags.help = true;
    else if (a === '-v') flags.version = true;
    else if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      const bool = ['http', 'lean', 'yes', 'help', 'version', 'json', 'remove', 'read-only'].includes(k);
      flags[k] = v ?? (bool || argv[i + 1] === undefined || String(argv[i + 1]).startsWith('--') ? true : argv[++i]);
    } else rest.push(a);
  }
  return { cmd: rest[0], args: rest.slice(1), flags };
}

export async function main(argv = process.argv.slice(2), io = {}) {
  const out = io.stdout || process.stdout;
  const err = io.stderr || process.stderr;
  const print = (s = '') => out.write(`${s}\n`);
  const { cmd, args, flags } = parseArgs(argv);
  for (const k of ['data', 'port', 'host', 'name', 'tools', 'expires', 'employee']) if (flags[k] === true) { err.write(`--${k} needs a value.\n`); return 1; }
  const dataDir = flags.data || defaultDataDir();
  if (flags.data) process.env.HERMOSO_DATA_DIR = flags.data;
  const rosterOpts = { dataDir, ...(io.rosterOptions || {}) };

  if (flags.version) { print(VERSION); return 0; }
  if (flags.help || !cmd || cmd === 'help') { print(HELP); return cmd || flags.help ? 0 : 1; }

  try {
    if (cmd === 'mcp') {
      const { serveStdio, serveHttp } = await import('./transports.js');
      const scope = flags.lean ? 'lean' : 'all';
      if (flags.http) await serveHttp({ ...rosterOpts, scope, port: Number(flags.port || process.env.PORT || 3333), host: flags.host || '127.0.0.1' });
      else await serveStdio({ ...rosterOpts, scope });
      return null;
    }

    if (cmd === 'tools') {
      const { tools } = await buildRoster(rosterOpts);
      let list = tools;
      if (args.length) {
        const { createToolIndex } = await import('@hermoso/agent');
        const names = createToolIndex(tools).search(args.join(' '), { limit: 15 });
        list = names.map((n) => tools.find((t) => t.name === n));
      }
      if (flags.json) print(JSON.stringify(list.map(({ name, description, group, inputSchema }) => ({ name, description, group, inputSchema })), null, 2));
      else for (const t of list) print(`${t.name.padEnd(28)} ${t.group.padEnd(10)} ${t.description.split(/(?<=\.)\s/)[0].slice(0, 100)}`);
      if (!list.length) print('No tools match.');
      return 0;
    }

    if (cmd === 'call') {
      const [name, json] = args;
      if (!name) { err.write('Usage: hermoso-mcp call <tool> [json] [--yes]\n'); return 1; }
      let input = {};
      if (json) { try { input = JSON.parse(json); } catch { err.write('The arguments must be a JSON object.\n'); return 1; } }
      const roster = await buildRoster(rosterOpts);
      const { createMcpServer } = await import('./server.js');
      const { fileStore } = await import('@hermoso/core');
      const { join } = await import('node:path');
      const files = fileStore({ dir: join(dataDir, 'files') });
      const { callTool } = createMcpServer({ tools: roster.tools, files, context: async () => ({ brand: await roster.brand.get(), memory: roster.memory }) });
      const r = await callTool(name, { ...input, ...(flags.yes ? { confirm: true } : {}) });
      const text = r.content.map((c) => c.text).join('\n');
      (r.isError ? err : out).write(`${text}\n`);
      if (r.isError && /confirm: true/.test(text)) err.write('Run again with --yes to approve.\n');
      return r.isError ? 1 : 0;
    }

    if (cmd === 'brand') {
      const { brand } = await buildRoster({ ...rosterOpts, packages: false });
      if (args[0] || flags.describe) {
        const p = await brand.draft({ domain: args[0] || '', description: flags.describe || '' });
        print(JSON.stringify(p, null, 2));
      } else {
        const p = await brand.get();
        print(p ? JSON.stringify(p, null, 2) : 'No brand yet. Draft one: hermoso-mcp brand example.com');
      }
      return 0;
    }

    if (cmd === 'connect') {
      const core = await import('@hermoso/core');
      const account = flags.account || core.defaultAccountId();
      const [provider, json] = args;
      if (!provider) {
        const stored = await core.credentialStore.list(account);
        print(stored.length ? `Stored for account "${account}": ${stored.join(', ')}` : `Nothing stored for account "${account}" yet. Usage: hermoso-mcp connect <provider> '<json>'`);
        return 0;
      }
      if (flags.remove) {
        print(await core.credentialStore.delete(account, provider) ? `Removed ${provider} for account "${account}".` : `Nothing stored for ${provider} on account "${account}".`);
        return 0;
      }
      let value;
      try { value = JSON.parse(json || ''); } catch { value = null; }
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        err.write('Give the credentials as a JSON object, e.g. hermoso-mcp connect bluesky \'{"identifier":"me.bsky.social","appPassword":"..."}\'.\nThe fields per channel: packages/publish/docs/bring-your-own-app.md; per ad platform: hermoso-mcp call list_ad_platforms.\n');
        return 1;
      }
      await core.credentialStore.set(account, provider, value);
      print(`Saved ${provider} credentials for account "${account}" (${Object.keys(value).join(', ')}), encrypted on this machine.`);
      return 0;
    }

    if (cmd === 'access' || cmd === 'pair') {
      const { accessStore, parseDuration } = await import('./access.js');
      const store = accessStore({ dataDir });
      const base = String(process.env.HERMOSO_PUBLIC_URL || process.env.HERMOSO_LOCAL_URL || '').replace(/\/+$/, '') || '<your server address>';
      const tools = typeof flags.tools === 'string' ? flags.tools.split(',').map((x) => x.trim()).filter(Boolean) : null;
      if (cmd === 'pair') {
        const { code, expiresAt } = await store.createPairingCode({ name: flags.name, readOnly: !!flags['read-only'], tools });
        print(`Pairing code (single use, until ${expiresAt}):\n  ${code}`);
        print(`Where you are asked to pair a self-hosted Hermoso, enter your server address (${base}) and this code.`);
        return 0;
      }
      const [sub, id] = args;
      if (sub === 'create') {
        const { key, record } = await store.createKey({ kind: 'link', name: flags.name, readOnly: !!flags['read-only'], tools, expiresInMs: parseDuration(flags.expires) });
        print(`Connector link "${record.name}" (id ${record.id}${record.readOnly ? ', read-only' : ''}${record.tools ? `, ${record.tools.length} tools` : ''}${record.expiresAt ? `, expires ${record.expiresAt}` : ''}). Shown once:`);
        print(`  ${base}/mcp/${key}`);
        print('Add it as a custom connector in claude.ai or ChatGPT (no authentication). Revoke it with: hermoso-mcp access revoke ' + record.id);
        return 0;
      }
      if (sub === 'revoke') {
        if (!id) { err.write('Usage: hermoso-mcp access revoke <id>\n'); return 1; }
        if (await store.revoke(id)) { print(`Revoked ${id}.`); return 0; }
        err.write(`No live key with id ${id}.\n`); return 1;
      }
      if (sub) { err.write('Usage: hermoso-mcp access [create|revoke <id>]\n'); return 1; }
      const keys = await store.list();
      if (!keys.length) print('No connector links or relay keys yet. Make one: hermoso-mcp access create --name claude');
      for (const k of keys) print(`${k.id}  ${k.kind.padEnd(5)}  ${(k.revokedAt ? 'revoked' : k.expiresAt && Date.parse(k.expiresAt) < Date.now() ? 'expired' : 'live').padEnd(7)}  ${k.readOnly ? 'read-only' : 'full     '}  ${k.tools ? `${k.tools.length} tools` : 'all tools'}  ${k.name}  (used ${k.lastUsedAt || 'never'})`);
      return 0;
    }

    if (cmd === 'skills') {
      const skills = await import('@hermoso/skills');
      if (args[0]) {
        const e = skills.getEntry(args[0]);
        if (!e) { err.write(`No skill, playbook or employee named "${args[0]}".\n`); return 1; }
        print(e.kind === 'employee' ? skills.employeeInstructions(e.name) : e.body);
      } else {
        for (const [label, list] of [['Skills', skills.listSkills()], ['Playbooks', skills.listPlaybooks()], ['Employees', skills.listEmployees()]]) {
          print(`${label}:`);
          for (const e of list) print(`  ${e.name.padEnd(30)} ${String(e.summary).slice(0, 90)}`);
        }
      }
      return 0;
    }

    if (cmd === 'chat') {
      const { createAgent } = await import('@hermoso/agent');
      const rl = io.readline || createInterface({ input: io.stdin || process.stdin, output: out });
      const ask = async (q) => (await rl.question(q)).trim();
      let instructions = '';
      if (flags.employee) instructions = (await import('@hermoso/skills')).employeeInstructions(flags.employee);
      const { fileStore } = await import('@hermoso/core');
      const { join } = await import('node:path');
      const agent = await createAgent({
        dataDir,
        instructions,
        files: fileStore({ dir: join(dataDir, 'files') }),
        ...(io.agentOptions || {}),
        approve: async (a) => /^y(es)?$/i.test(await ask(`\n${a.summary}\nApprove ${a.tool}? [y/N] `)),
        onEvent: (e) => { if (e.type === 'tool_call') err.write(`  · ${e.tool}\n`); },
      });
      let sessionId = flags.session;
      const turn = async (message) => {
        const r = await agent.run({ message, sessionId });
        sessionId = r.sessionId;
        print(`\n${r.reply}\n`);
      };
      try {
        if (args.length) { await turn(args.join(' ')); return 0; }
        print('Hermoso agent. Type a request; an empty line or Ctrl+D quits.');
        for (;;) {
          let line;
          try { line = await ask('> '); } catch { break; }
          if (!line) break;
          await turn(line);
        }
        return 0;
      } finally { if (!io.readline) rl.close(); }
    }

    err.write(`Unknown command "${cmd}".\n\n${HELP}\n`);
    return 1;
  } catch (e) {
    err.write(`${e.message || e}\n`);
    return 1;
  }
}
