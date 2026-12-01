# @hermoso/launch

The open-source Lovable alternative: describe a site or a web app, and an AI writes its full code (your own, over MCP,
or the built-in agent), runs it with a real backend, tests it, fixes what breaks, and keeps changing it on your
follow-ups. Then put it live in one click.

## Build with your own AI, deploy to Hermoso

The main way to use Launch: the AI you already use (Claude, ChatGPT, Cursor, Claude Code or any MCP client) writes the
site's code, and Launch runs it, checks it and puts it live. Nothing here calls a model, so building costs nothing on
this side. Connect the Hermoso MCP server (`npx -y @hermoso/mcp mcp`) or use the CLI, then ask your AI for the site. It works
through these tools (`getTools()` from this package):

| Tool | What it does |
| --- | --- |
| `launch_guide` | The project layout and the backend every site gets (accounts, database, uploads, payments, email, realtime). Read first. |
| `launch_create_project` | A new project folder, empty or from a landing, waitlist or app starter. |
| `launch_list_files` / `launch_read_file` | What is in a project. |
| `launch_write_file` / `launch_edit_file` / `launch_delete_file` | Write whole files or exact search/replace edits. |
| `launch_check` | Build it, run it locally with its backend and exercise it; reports broken pages, assets, scripts and server errors. |
| `launch_http` | Call the running site like a browser (sign up, then call signed-in routes) to test server code. |
| `launch_deploy_targets` / `deploy_site` | Where it can go and what each target needs; deploy (to Hermoso by default). Deploying asks for your yes. |

Projects are plain folders (`$HERMOSO_DATA_DIR/launch/projects/<name>`), so you can open them in your editor too.

## Or the built-in agent

- **The agent writes the code.** HTML, CSS, browser JavaScript and, when the app needs data or accounts, server code
  (`functions/_worker.js`) on the runtime's database, accounts, uploads, payments, email and realtime APIs. It works
  through tools: `list_files`, `read_file`, `write_file`, `edit_file` (exact search/replace diffs), `delete_file`,
  `generate_image`, `check` and `http`, and finishes only when the check passes.
- **It runs what it writes.** `check` builds the project, serves it in the local runtime and reports broken pages,
  missing assets, scripts that do not parse and server errors from the logs. `http` lets it sign up, sign in and call
  its own API like a browser. It reads the results and fixes the code, turn after turn.
- **Follow-ups edit, they do not regenerate.** "Add a pricing page", "add login": the agent changes only the files the
  request needs, with diffs, and every turn can be undone.
- **Any model.** It runs on `@hermoso/core` `providers.text` (hosted Hermoso by default, or your own provider), with
  native tool calls or, for text-only models, a JSON protocol over the same tools. Images come from `providers.image`.
- **Templates are optional starters.** Begin from a landing, waitlist or app starter, or from nothing.
- **The runtime.** Every site gets the same backend wherever it runs: email and password, magic-link and Google sign-in
  for its users; a SQL database; file uploads; checkout on your own Stripe account; realtime rooms; email templates with
  a suppression list; lead forms; private pages and review links; redirects and a custom 404; generated `robots.txt`,
  `sitemap.xml` and a privacy page with a cookie banner; previews of every version, rollback and A/B tests.
- **Operate.** Database backups and restore, server logs, site-user admin (disable, reset password, delete), the email
  report, an SEO audit with the exact fix for each finding, and export to a folder or a GitHub commit.

## Deploy targets

| Target | What you get | Needs |
| --- | --- | --- |
| **`hermoso` (default)** | One-click "Deploy to Hermoso". Hermoso manages the address, custom domains and certificates, the database, backups, site users, email and logs. | `HERMOSO_API_KEY` |
| `cloudflare` | Your own account: one Worker with static assets, plus its own D1 database, KV namespace, R2 bucket and realtime Durable Object when the site needs them. | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |
| `vercel` | Your own account: a static deployment with redirects and lead forms (forwarded to `LEAD_WEBHOOK_URL`). Sites with server code need `hermoso` or `cloudflare`. | `VERCEL_TOKEN` |

## Quick start

```sh
export HERMOSO_API_KEY=...            # hosted models + Deploy to Hermoso (or configure your own provider in @hermoso/core)
npx -y @hermoso/launch generate "A booking app for a dog-walking service: people sign up, book a walk, see their walks" --out site
npx -y @hermoso/launch change site "add a pricing page: a 30-minute walk is $25"
npx -y @hermoso/launch dev site           # http://site.localhost:8787
npx -y @hermoso/launch deploy site        # Deploy to Hermoso
npx -y @hermoso/launch deploy site --target cloudflare
```

From source, in a checkout of the [monorepo](https://github.com/hermoso-ai/hermoso):

```sh
git clone https://github.com/hermoso-ai/hermoso.git && cd hermoso && npm install
node packages/launch/bin/hermoso-launch.mjs generate "A waitlist page for a bakery" --out site
node packages/launch/bin/hermoso-launch.mjs dev site
```

`generate --offline` fills a template from your words with no model at all, for a starting point you edit.

## In code

```js
import { createLocalRuntime, createBuildSession, deploy } from '@hermoso/launch';

const runtime = createLocalRuntime({ dir: '.hermoso/local' });       // every project in one folder, *.localhost addresses
await runtime.listen(8787);
const session = await createBuildSession({ runtime, slug: 'pawsome-walks' });

await session.send('A booking app for a dog-walking service in Austin', { onEvent: console.log });
await session.send('Add a pricing page');                             // edits the existing files
await session.undo();                                                 // back to before that turn

await deploy({ slug: session.slug, input: { files: session.project.toFiles() } });   // Hermoso (default)
```

Each `send` answers `{ reply, ok, changes: [{ path, kind, added, removed }], check, version, previewUrl }` and streams
`file`, `check`, `http`, `message` and `done` events while it works.

## What a site may contain

Plain web files (`index.html` required). Optional extras the runtime understands:

| File | Meaning |
| --- | --- |
| `functions/_worker.js` | Server code: an ordinary Workers module (`export default { fetch, scheduled }`). Gets `env.DB`, `env.KV`, `env.FILES`, `env.EMAIL`, `env.SITE` and your secrets; the signed-in user arrives in `x-hermoso-user-id` / `x-hermoso-user-email`. |
| `hermoso.json` | `{ "api": ["/api/"], "crons": ["*/15 * * * *"], "redirects": [...], "payments": { "prices": { "pro": { "name": "Pro", "amount": 1900, "currency": "usd" } } } }` |
| `_redirects` | `/from /to [status]` per line; `:name` and a trailing `*` (`:splat`) work. |
| `emails/<name>.html` (+ `.txt`) | Email templates: `env.EMAIL.send({ to, template: 'welcome', data })`. Never served. |
| `404.html` | The nearest one up the path answers a missing page. |

A form opts into lead capture with `data-hermoso-lead`; every other form posts wherever its HTML says.

Runtime routes under `/_hermoso/`: `auth/signup`, `auth/login`, `auth/logout`, `auth/me`, `auth/magic-link`,
`auth/google`, `auth/reset`, `upload`, `files/<key>`, `checkout`, `stripe/webhook`, `realtime/<room>`, `lead`,
`forms.js`, `consent.js`, `access`, `cron`.

## Hooks and providers

Every model call and image goes through `@hermoso/core` (`providers.text`, `providers.image`) and its hooks (no-ops
here). Pass your own `providers`, `hooks`, `hosted` client or `fetch` to any call to replace them.

## Tests

`npm test` runs the agent end to end against a scripted model: it writes a multi-file app with server code, the check
and its own http calls expose two bugs, it fixes them with diffs, a follow-up adds a page, undo restores it, and the
finished app runs both in the local runtime and as a generated Cloudflare Worker. The runtime, admin tools and the
three deploy targets are tested the same way. The local database needs Node 22.5+.

Apache-2.0
