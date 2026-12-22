---
name: launch-a-site
description: >-
  Put a website the user wrote with Claude live on Hermoso hosting, change it, roll it back or take it offline, check
  its search basics, and read how it is doing (visits, sign-ups, server logs, hosting usage). Use when the user says
  "put this page live", "publish my site", "update the headline on my site", "undo that change", "take my site down",
  "is my site set up for search", or "how many people visited my site". NOT for: domains, DNS, email forwarding or
  payments (use domain-email-payments).
argument-hint: "[what to publish or check, e.g. 'the landing page we just wrote, as my-bakery']"
---

# Launch a site

Hermoso hosts the files the user and Claude wrote and writes none of their content; it adds its analytics tag and a
forms helper to each HTML page. Some accounts' pages also carry a small "Made with Hermoso" link to hermoso.ai (beside a
Report link) in the bottom-right corner. Tell the user their pages may carry it before the first publish; the publish
reply says so when they do. A site lives at
`https://<name>.hermoso.page` and can later be served on the user's own domain. Every published file is public.

## How the server confirms a change
Publishing, changing, rolling back and taking a site offline each run in two steps. The first call changes nothing
and returns a preview of exactly what will change, with a single-use confirmation code. Show the preview to the user,
and after their yes call the same tool again with the same arguments plus `confirmationCode`. In a client that
supports confirmation forms the server asks the user in a form instead. Any change to the arguments needs a new
preview, and a code works once and expires after 10 minutes.

Three calls run in one step, with no preview: `upload_file` (stores the file at a public URL and changes no site),
`start_payments_onboarding` (runs the business check, a small credit charge, and creates a Stripe seller account) and
`set_site_spend_cap` (at the cap every hosted site is paused). Tell the user what each will do before calling it.

## Before you start
- This plugin connects the Hermoso Launch Your Business server (`https://app.hermoso.ai/mcp/launch`). The first time
  one of its tools runs, sign in with your Hermoso account in the browser page that opens (in Claude Code, `/mcp` and
  then `hermoso-launch`). No account yet: create one free at https://app.hermoso.ai.
- `list_pages` lists the sites the brand already has. Read it first, so a change goes to the right site and a new
  business does not overwrite an old one.

## Step 1. Get the files right before publishing
- Write the site as plain web files: `index.html` plus any CSS, JavaScript, images and fonts (up to 100 files; some accounts take fewer, and a publish that is over says the number).
- Never put a key, password or token in a page file. Every file is public.
- A sign-up form marked `data-hermoso-lead` sends its sign-ups to the brand's lead list.
- A file the user already has (a logo, a photo, a PDF) goes through `upload_file` first; the site file then points at
  it as `{path, url}`.

## Step 2. Publish
`publish_page` with a `name` (3 to 40 lower-case letters, digits and dashes) and either `html` or `files`. Use
`live` false for a preview the user can look at first. After the confirmed call, give the user the live address and
the preview link from the reply.

## Step 3. Change, roll back or take offline
- A change: `update_page` with only the files that change (`files`), `remove` for files to delete, or `setLive` with a
  version number to make an earlier version live. `abTest` with a `version` and a `split` shows that version to part
  of the visitors.
- To edit a file, read its current source with `get_page` and `file`, change it, and send it back with `update_page`.
- An undo: `rollback_page` puts the site back on the version before the current one.
- Offline: `unpublish_page` needs `confirm` true in the call; say plainly that the address and every preview link stop
  working, including for any ads that point at it.

## Step 4. Check and report
- `audit_page` lists search and sharing basics to fix (title, description, headings, alt text, Open Graph and so on).
- `get_page` with a `platform` (for example meta or google) returns the site address tagged for an ad on that platform.
- `hermoso_tag_report` gives visits, leads, purchases and revenue by channel, source, campaign or landing page.
- `list_site_users` lists people who signed up through the site's own sign-in; `site_logs` shows its server errors.
- `list_site_usage` shows this month's hosting usage and the credits it comes to; `set_site_spend_cap` sets a monthly
  cap. Report the numbers as the tools return them, with no rounding into a story.
