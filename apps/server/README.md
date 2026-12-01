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

- **Bearer**: `HERMOSO_SERVER_TOKEN`, or a token generated into the data directory on first start and printed once.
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
