# Security Policy

## Reporting a vulnerability

Please report security issues privately to **hello@hermoso.ai** with the subject line "Security". Do not open a public GitHub issue for a suspected vulnerability.

Include what you found, how to reproduce it, and the affected surface:

- the hosted MCP server at `https://app.hermoso.ai/mcp`,
- the `hermoso` npm package and CLI, or
- the skills and plugins in this repository.

We aim to acknowledge a report within 3 business days and will keep you updated until the issue is resolved.

## Supported versions

Security fixes go into the latest published release of the `hermoso` npm package and the current hosted MCP server. Older releases do not receive fixes, so upgrade to the latest version.

## Keys and credentials

- Agent keys (`hmk_…`) are per-user secrets. Never commit one to a repository or paste it into a public issue. If a key is exposed, revoke it in the app at app.hermoso.ai under **MCP & CLI → Terminal & API keys**.
- This repository contains no credentials. The skills run the `hermoso` CLI, which reads the sign-in stored by `hermoso auth login`.
