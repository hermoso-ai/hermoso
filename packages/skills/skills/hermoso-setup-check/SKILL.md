---
name: hermoso-setup-check
description: Check that a Hermoso MCP setup is ready before a job starts (the server is connected, models are configured, the brand profile exists and the needed platform connectors are connected). Reads only, changes nothing, and ends with a short list of what to fix. Use when the user says "is Hermoso set up", "check my setup" or "what do I still need to connect", or before a first run of any other Hermoso skill.
---

# Hermoso: setup check

A read-only health check. It looks at the things every Hermoso job leans on and tells the user, in plain words,
what is ready and what to fix first. It never changes anything on its own.

## Where these tools run
On the open `@hermoso/mcp` server the reads are `get_brand`, `list_ad_platforms` (which ad platforms have their
credentials set) and the tool list itself; fixes go through `draft_brand` and `update_brand`. On hosted Hermoso
(`HERMOSO_API_KEY`, MCP at `https://app.hermoso.ai/mcp`), the reads also include `hermoso_capabilities`,
`list_brands`, `list_product_photos`, `list_connectors`, `list_connector_accounts`, `list_linkedin_pages`,
`get_settings` and `manage_post_queues`, and the fixes `set_product_image` (hosted), `set_connector_accounts`
(hosted) and `update_settings` (hosted). Run whichever the connected server has.

## What it checks, in this order
Run every read even when an early one finds a problem, so the user gets the whole list at once.

### 1. The MCP server
- List the tools the Hermoso server exposes. If none come back, the server is not connected to this agent: point
  the user at the project README for the command that adds it.
- A tool a skill names but the list does not show may be held out of the short list: `find_tools` searches the
  full set and `call_tool` runs a tool by name.

### 2. Models
- Generation and writing tools need models. Either `HERMOSO_API_KEY` is set (generation runs on hosted Hermoso, the
  default), or the server has the user's own model keys in its environment (the project's `.env.example` lists
  them).
- On hosted Hermoso, `hermoso_capabilities` lists the models the server can reach right now. An empty image or video
  list means nothing is configured for that kind of generation. On the open server, a generation tool that has no
  model configured says so when called.
- Never print a key. Report only whether one is set.

### 3. The brand
- `list_brands` and `get_brand`: is a brand saved, and does it have the fields every job reads (name, website, what
  they sell, audience, voice, logo, colours)?
- For a physical product, `list_product_photos`: no real product photo means a render has to invent the packaging.

### 4. Platform connectors
- `list_connectors`: what is connected and what is not, and any connection whose permissions are out of date (the
  user reconnects it; no retry fixes that).
- `list_connector_accounts` with no `provider`: every account each connection can act as, and which of them THIS
  brand may use. A connected account that is not ticked for the brand cannot be posted to or spent from.
- If the user named a job, check the channels that job needs (for example a LinkedIn company Page also needs its id
  from `list_linkedin_pages`).

### 5. Defaults (optional)
- `get_settings`: the language every ad and caption is written in.
- `manage_post_queues` with `action: "list"`: posting times and time zone. With none saved, a queued post has no slot.

## The report
```
Ready: MCP server (tools listed), models, brand profile, Instagram, X
Fix first:
1. No video models available: set HERMOSO_API_KEY or add your own key for a video model.
2. LinkedIn is connected but no company Page is ticked for this brand. Tell me which Page and I will tick it.
Could not read: Search Console (the read failed, so this says nothing either way).
```
- Order fixes by what blocks the user's job first, then by how quick they are. Each fix carries one exact action.
- A read that failed is "could not read", never "missing" and never "zero". Try it once more before reporting it.
- Keep secrets out of the report: never print a key, a token or a password, even if a tool returned one.

## Fixing, only with a yes
When the user says yes to a fix you can make from here, make exactly that one (`draft_brand`, `update_brand`, and
on hosted Hermoso `set_product_image` (hosted), `set_connector_accounts` (hosted) with the account the user picked,
`update_settings` (hosted)), then run the read again and show the new result. On the open server a product photo is
passed per render instead, in `productImages`.
