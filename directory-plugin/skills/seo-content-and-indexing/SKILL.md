---
name: seo-content-and-indexing
description: >-
  Find keywords with real search demand, write a content brief, write a blog post and publish it after the user
  approves it (a Hermoso-hosted site, WordPress, a Shopify blog, Webflow or Wix), get it indexed, and read how it does
  at 7, 28 and 90 days. Use when the user asks for keyword research, a content brief, an SEO article, or what to write
  to rank. NOT for: checking AI answers (use ai-search-check) or auditing an existing page (use seo-fix-pages).
argument-hint: "[a topic or keyword, e.g. 'suede shoe care']"
---

# Content that ranks, from keyword to indexed post

## How the server confirms a change
Publishing a post or a page runs in two steps. The first call changes nothing and returns a preview of exactly what
will be published, with a single-use confirmation code. Show the preview to the user, and after their yes call the
same tool again with the same arguments plus `confirmationCode`. In a client that supports confirmation forms the
server asks the user in a form instead. Writing a draft publishes nothing and needs no code.

## Before you start
- This plugin connects the Hermoso SEO, AEO & AI Search server (`https://app.hermoso.ai/mcp/seo-ai-search`). The first time
  one of its tools runs, sign in with your Hermoso account in the browser page that opens (in Claude Code, `/mcp` and
  then `hermoso-seo`). No account yet: create one free at https://app.hermoso.ai.
- `get_brand` gives the brand's voice and website; `list_search_console_sites` the Search Console property.

## Step 1. Keywords
`seo_keyword_research` with a `seed` returns keywords grouped into clusters. Every number says what it is (a Keyword
Planner volume, a Bing count, the site's own Search Console impressions) or that there is none; never add different
kinds together or fill a gap with a guess. Pick one cluster with the user, preferring a search the site already shows
up for at positions 8 to 20.

## Step 2. Brief
`seo_content_brief` with the `keyword` writes the brief (it uses credits). Show it and change it with the user before
anything is written. The pages it compares are the ones passed or the brand's saved competitors, not Google's top
results, and the brief says so.

## Step 3. Draft, approve, publish
`write_and_publish_seo_post` writes a draft from the brief (credits; nothing is published). Show the exact title, slug,
description and body. Revisions the user writes are saved exactly as written. Publish only after a clear yes to that
draft, with its approval code. A post the user writes with you can also go out directly with `post_to_wordpress`,
`post_to_shopify_blog`, `post_to_webflow` or `post_to_wix`, or as a page with `publish_page` or `update_page`.
On some accounts a page or post on a Hermoso-hosted site carries a small "Made with Hermoso" link to hermoso.ai in its
bottom-right corner. Say it may before publishing there; the reply says so when it does.

## Step 4. Indexed and measured
On publish the URL is submitted to IndexNow, the Search Console sitemap and Bing where the site is verified. For a post
published another way, `submit_indexnow`, `submit_bing_webmaster_urls` and `submit_search_console_sitemap` do it.
`seo_post_performance` shows each post's readings at 7, 28 and 90 days. A reading that could not be taken says why; it
is never a zero.

## Do not
- Do not publish a draft the user has not read and approved.
- Do not state a search volume or a ranking the tools did not return.
