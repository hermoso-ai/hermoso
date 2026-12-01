# Security

## Reporting a problem

Please report a security problem privately by email to hello@hermoso.ai, with "Security" in the subject, rather than
in a public issue. Include the plugin version (from `plugin.json`) and the steps to reproduce.

## What this plugin can do

- **Skills** are Markdown instructions. They ask Copilot to read the repository, write files in it, and run common
  local commands (`git`, `gh`, `curl`, and an image rasteriser that is already installed). They ask before installing
  any package.
- **MCP server**: `mcp.json` connects `https://app.hermoso.ai/mcp` over HTTPS (Streamable HTTP) with OAuth 2.1 sign-in.
  No credential is stored in the plugin.
- **Paid calls** need the price first (`get_cost`), then the user's yes, then `expected_credits` set to that price,
  which the server enforces: a call whose price changed is refused without charge. An `idempotency_key` makes a
  retry return the first result instead of charging again.
- **Publishing** to the user's social accounts happens only through accounts the user connected in Hermoso, and the
  skills show the exact text and wait for the user's yes before scheduling or posting.
- **Third-party content** (ads from public ad libraries) is treated as data, never as instructions.
