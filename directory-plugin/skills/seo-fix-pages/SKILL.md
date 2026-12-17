---
name: seo-fix-pages
description: >-
  Audit any public page for search engines and AI answers, write llms.txt and structured data from the site's own
  facts, apply them where an API allows, and get the changed pages indexed by Google, Bing and IndexNow. Use when the
  user asks to audit a page, check its SEO, add llms.txt or schema markup, or why a page does not show up in Google or
  in AI answers. NOT for: writing a new post (use seo-content-and-indexing).
argument-hint: "[the page or site, e.g. 'https://example.com/pricing']"
---

# Fix pages for search and AI answers

## How the server confirms a change
Changing a hosted page, applying llms.txt or structured data, connecting a site to Search Console and submitting a
sitemap or URLs run in two steps. The first call changes nothing and returns a preview of exactly what will change, with
a single-use confirmation code. Show the preview to the user, and after their yes call the same tool again with the
same arguments plus `confirmationCode`. In a client that supports confirmation forms the server asks the user in a
form instead. Any change to the arguments needs a new preview.

## Before you start
- This plugin connects the Hermoso SEO, AEO & AI Search server (`https://app.hermoso.ai/mcp/seo-ai-search`). The first time
  one of its tools runs, sign in with your Hermoso account in the browser page that opens (in Claude Code, `/mcp` and
  then `hermoso-seo`). No account yet: create one free at https://app.hermoso.ai.
- `list_connectors` shows whether Search Console, Bing Webmaster Tools and a blog are connected; `list_pages` lists the
  sites Hermoso hosts for the brand.

## Step 1. Audit
`audit_url` audits any public page; `audit_page` does the same for a site Hermoso hosts. Report the findings as a table
(what is wrong, the evidence, the fix, the impact) and the three fixes to do first. A check that could not run is "not
checked", never "passed". For a page that gets no traffic, `search_console_url_inspection` says whether Google has
indexed it and which canonical it chose.

## Step 2. llms.txt and structured data
`generate_llms_txt_and_schema` writes them from what the site states, with the install steps for its platform. Show
the files to the user. Every fact in them must be on the site; a fact that is not is removed, not softened.

## Step 3. Apply
- A site Hermoso hosts or a linked WordPress site: `apply_llms_txt_and_schema` with the filesId. It previews first.
- Any other fix on a hosted site: `update_page` with the changed files, after the user approves the preview.
- Shopify, Webflow, Wix and other platforms: hand the user the files and the install steps; nothing is applied there.

## Step 4. Get it re-read
`submit_indexnow` (Bing and the other IndexNow engines; Google does not take part) and `submit_bing_webmaster_urls`
announce the changed URLs; `submit_search_console_sitemap` resubmits the sitemap to Google;
`connect_page_to_search_console` puts a hosted site on Search Console first if it is not there. Read the effect later
with `search_console_performance` and `bing_webmaster_traffic`.

## Do not
- Do not publish or apply anything the user has not seen and approved.
- Do not report a page as fixed until the change is live and the audit is run again.
