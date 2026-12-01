# Launch builder

Chat with an AI agent that writes your site or web app, and watch it run live beside the chat: the agent writes every
file, runs it with its accounts, database and email, tests it, fixes what breaks, and keeps going on your follow-ups.
Built on [`@hermoso/launch`](../../packages/launch).

```sh
npm start        # builder: http://localhost:5173   previews: http://<name>.localhost:8787
```

- **Chat**: describe what to build ("a booking app for a dog-walking service") and follow up ("add a pricing page",
  "add login"). Each step streams in: files written and edited, checks, the agent's own test requests.
- **Live preview**: the app runs in the local runtime as it is built, server code included. **Code** shows every file
  and lets you edit and save one by hand.
- **Undo** reverses the last turn. **Template only** starts from a starter with no model.
- **Deploy**: **Hermoso** is the default (one click, managed domain, database, backups, users, email and logs). Your
  own **Cloudflare** account (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`) or **Vercel** (`VERCEL_TOKEN`) are the
  alternatives.

**The builder runs on your own model key**: Anthropic, Google or OpenAI, added under **Settings** (kept on this machine
only) or by env (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`; `LAUNCH_TEXT_PROVIDER` / `LAUNCH_TEXT_MODEL` to
choose). No key? Build with your own AI instead: connect the Hermoso MCP server or CLI to Claude, ChatGPT, Cursor or
Claude Code and use the `launch_*` tools (see `packages/launch`); the projects and Deploy work the same.

`HERMOSO_API_KEY` is used for **Deploy to Hermoso** only. Other settings: `LAUNCH_PORT`, `LAUNCH_PREVIEW_PORT`,
`LAUNCH_DATA_DIR`, `HERMOSO_API_BASE`. Node 22.5+.

Apache-2.0
