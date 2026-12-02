# @hermoso/mcp

One MCP server for every open Hermoso package (ad research, creative, publishing, ads and the rest), plus the `hermoso-mcp` command line and agent chat.

## Connect an MCP client

stdio (Claude Desktop, Claude Code, Cursor, VS Code):

```json
{ "mcpServers": { "hermoso": { "command": "npx", "args": ["-y", "@hermoso/mcp", "mcp"], "env": { "HERMOSO_API_KEY": "…" } } } }
```

Streamable HTTP:

```sh
npx -y @hermoso/mcp mcp --http --port 3333            # http://127.0.0.1:3333/mcp
MCP_TOKEN=a-long-random-string npx -y @hermoso/mcp mcp --http --host 0.0.0.0   # beyond this machine, a bearer token is required
```

From source, in a checkout of the [monorepo](https://github.com/hermoso-ai/hermoso):

```sh
git clone https://github.com/hermoso-ai/hermoso.git && cd hermoso && npm install
node packages/mcp/bin/hermoso.js mcp                      # stdio; use this path as the client's command
node packages/mcp/bin/hermoso.js mcp --http --port 3333
```

`--lean` lists only the core tools plus `find_tools` and `call_tool`; every other tool stays callable by name.

## What is included

Installing `@hermoso/mcp` brings ad research (`@hermoso/research`), creative (`@hermoso/creative`), publishing and
scheduling (`@hermoso/publish`), ads on every platform (`@hermoso/ads`), email (`@hermoso/email`) and Launch
(`@hermoso/launch`). CRM, analytics, commerce, creators and phone (`@hermoso/crm`, `@hermoso/analytics`,
`@hermoso/commerce`, `@hermoso/creators`, `@hermoso/phone`) are optional dependencies: npm installs them by default,
and a package that is missing (`--omit=optional`) is simply left out of the roster. The stderr line on start says how
many tools are listed and which packages are not installed.

## Files and accounts

Files a tool makes (a rendered ad, a captioned video) are kept in `<data dir>/files`. Over stdio a tool answers a
`file://` URL of the kept copy; over `--http` they are served at `/files/` with signed links. Ad platforms read their
environment variables (`META_ACCESS_TOKEN` and the rest; `list_ad_platforms` shows which are connected), and
publishing channels read credentials stored with `hermoso-mcp connect <provider> '<json>'`.

## Approvals

Publishing, sending, spending money on an ad account and deleting are refused until the call is repeated with `confirm: true`. The refusal says exactly what would happen, so the client can show the user and ask first. New campaigns and ads are created paused.

## CLI

The package has one command, `hermoso-mcp`, which is what `npx @hermoso/mcp` runs. Install it to call it directly
(Node 22.5+). It installs alongside the separate [`hermoso`](https://www.npmjs.com/package/hermoso) CLI for hosted Hermoso:

```sh
npm install -g @hermoso/mcp
hermoso-mcp chat "find my competitors and pull their longest-running ads"
hermoso-mcp chat --employee performance-marketer      # interactive; asks before anything is posted, spent or deleted
hermoso-mcp tools schedule                            # search tools
hermoso-mcp call find_competitors '{"domain":"example.com"}'
hermoso-mcp call publish_post '{"channel":"x","text":"hello"}' --yes
hermoso-mcp brand example.com                         # draft the brand profile
hermoso-mcp skills copywriter
hermoso-mcp connect bluesky '{"identifier":"you.bsky.social","appPassword":"…"}'   # store a channel's credentials
```

Brand, memory and conversations are kept in `~/.hermoso` (`--data` or `HERMOSO_DATA_DIR` to change).

Models: the hosted Hermoso API by default (`HERMOSO_API_KEY`), or your own provider keys through `@hermoso/core`.

Apache-2.0
