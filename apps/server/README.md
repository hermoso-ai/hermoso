# Hermoso server

The self-host process: one port for everything, plus the background worker.

```sh
npm start            # from the repo root, or: docker compose up -d --build
```

| Route | What it does | Auth |
| --- | --- | --- |
| `GET /health` | up or not, how many tools (the same number `tools/list` answers), which packages loaded | public |
| `GET /files/<key>` | files the tools made (ads, videos, captions), kept in `<data dir>/files` | signed link or bearer |
| `POST /mcp` | the MCP server over Streamable HTTP (stateless), every open package's tools | bearer |
| `POST /mcp/<key>` | the same MCP server for clients that cannot send a header (claude.ai, ChatGPT custom connectors) | connector link |
| `POST /relay/pair` | trade a one-time pairing code for a relay key: `{ code, tools[], client? }` → `{ token, id, tools, readOnly, server, version }` | pairing code |
| `GET /api/access/keys`, `POST /api/access/keys` | list connector links and relay keys; make a link: `{ name?, readOnly?, tools?, expires? }` (expires like 30d) → `{ key, url, record }` | bearer |
| `POST /api/access/keys/<id>/revoke` | revoke a link or relay key at once | bearer |
| `POST /api/access/pairing-codes` | make a one-time pairing code: `{ name?, readOnly?, tools? }` → `{ code, expiresAt }` | bearer |
| `POST /api/agent/chat` | one agent turn: `{ message, sessionId? }` → `{ reply, results, pending }` | bearer |
| `POST /api/agent/approve` / `reject` | run or drop an action the agent left waiting for a yes: `{ token, sessionId }` | bearer |
| `GET /api/tools` | the tool roster | bearer |
| `GET /api/webhooks` | the latest verified webhook deliveries | bearer |
| `/webhooks/meta`, `/webhooks/publish/<whatsapp\|line\|telegram>` | comments and messages → DM automations and the inbox | signature |
| `/webhooks/email/<resend\|sendgrid\|mailgun\|postmark\|ses>` | delivery, bounce and complaint events | signature |
| `/webhooks/phone/<twilio\|telnyx>` | SMS and call events | signature |
| `/webhooks/crm/<stripe\|shopify\|paddle\|whop\|chargebee>` | payments and orders → conversions | signature |
| `/tools/`, `POST /api/tools/<slug>` | the free marketing tools (AI ones need the bearer unless `FREE_TOOLS_PUBLIC=1`) | public |
| `<project>.localhost:PORT` | previews of Launch projects built through the `launch_*` tools | public |

- **Bearer**: `HERMOSO_SERVER_TOKEN`, or a token generated on first start into `<data dir>/server-token` (mode 600). The
  start-up log shows only its first four characters and that path, since logs are often shipped elsewhere; read the
  file to get it. Only when the file cannot be written is the whole token printed, once, and it then changes on restart.
- **Connector links and relay keys** are separate from the bearer and open only MCP: they are not accepted on `/api`,
  on `/files` or by the agent (tool results still carry signed file links). Each can be read-only (only the tools
  marked read-only: nothing published, sent, changed, deleted or spent on ads, though they still read your data and can
  run paid lookups), limited to a tool list, or set to expire, and each is revoked on its own. Only a SHA-256 of each
  key is kept, in `<data dir>/connector-access.json` (mode 600, changed under a lock file the server and the CLI both
  honour), and the key is shown once. Make and revoke them with `hermoso-mcp access create|revoke` (a running server
  picks the change up) or the `/api/access` routes. A link key is part of its URL, so it shows up in proxy and tunnel
  access logs. `hermoso-mcp pair` prints a pairing code: single use, valid ten minutes, optionally limited with
  `--tools`, traded on `/relay/pair` for a relay key limited to the tools the relay named that this server has (a relay
  that names none gets nothing). Failed pairing attempts are limited to 30 an hour per address; behind your own proxy,
  set `TRUST_PROXY=1` so the address is the one your proxy saw.
- **Files**: a tool that makes a file answers a signed link to it on `/files/` (valid `HERMOSO_FILE_URL_TTL` seconds,
  30 days by default). The link's origin is `HERMOSO_PUBLIC_URL`, else `HERMOSO_LOCAL_URL` (Docker Compose sets it to
  `http://localhost:PORT`), else the host the MCP client used. The files live in the data directory (the `hermoso-data`
  volume under Docker), so they survive a restart.
- **Accounts**: ad platforms read their environment variables (`META_ACCESS_TOKEN`, ...); publishing channels read
  credentials stored with `docker compose exec hermoso node packages/mcp/bin/hermoso.js connect <provider> '<json>'`
  (or `node packages/mcp/bin/hermoso.js connect …` outside Docker). A call that names no account uses
  `HERMOSO_ACCOUNT`, else `default`.
- **Webhooks** are verified with each sender's own signature scheme and refuse every delivery until their secret is
  set (see `.env.example`). Each verified delivery is handled by its package, logged and queued as a `webhook.<area>`
  job for your own code.
- **The scheduler worker** claims due posts from the job queue every `WORKER_INTERVAL_MS` (default 15s) and publishes
  each exactly once, retrying only the channels that did not go out.
- **The Launch chat builder** starts on `LAUNCH_BUILDER_PORT` (5173) unless `LAUNCH_BUILDER=off`. It runs on your own
  model key; Docker Compose publishes it on this machine only.

In code: `createHermosoServer({ env, dataDir, port })` from `src/server.js` returns `{ server, listen, close, roster,
agent, runWorkerOnce }`.

Apache-2.0
