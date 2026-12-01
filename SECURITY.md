# Security

## Reporting a vulnerability

Report vulnerabilities privately to **security@hermoso.ai** (or hello@hermoso.ai with the subject "Security"), not in a
public issue or pull request.

Please include:

- what is affected: a package, file or route in this repository and its version or commit, the `hermoso` npm package
  and CLI (`packages/cli`), the skills and plugins in this repository, or the hosted service;
- how to reproduce it;
- the impact you expect.

We read every report and fix the issues we can confirm. There is no bug bounty and no guaranteed response time.

## Hosted Hermoso

If the issue affects hosted Hermoso (the app at app.hermoso.ai or the hosted MCP server at
`https://app.hermoso.ai/mcp`), say so in the report. Test only against accounts that are yours.

## Supported versions

Fixes land on the `main` branch and in the next release of each affected package: `@hermoso/*`, and `hermoso` on npm.
Older releases do not receive fixes, so upgrade to the latest version.

## Keys and credentials

- Hermoso agent keys (`hmk_…`) are per-user secrets. Never commit one to a repository or paste it into a public issue.
  If a key is exposed, revoke it in the app at app.hermoso.ai under **MCP & CLI → Terminal & API keys**.
- This repository contains no credentials. The skills run the `hermoso` CLI, which reads the sign-in stored by
  `hermoso auth login`; a self-hosted server keeps the credentials you connect in its own data directory.
