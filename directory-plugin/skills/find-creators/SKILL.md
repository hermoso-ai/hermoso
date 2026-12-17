---
name: find-creators
description: >-
  Find creators for a brand with Hermoso: search organic TikTok, Instagram Reels and YouTube for a niche, list the
  creators who post about it alphabetically with their public counts (posts found, median views and likes,
  followers), save the ones the user names to a shortlist, and track outreach (new, contacted, replied, booked,
  passed). Use when the user asks "find creators in <niche>", "who posts about <niche>", "build me an influencer
  shortlist", or "mark @handle as contacted". NOT for: running the campaign itself (use run-creator-campaign).
argument-hint: "[a niche, product category or hashtag, e.g. 'home espresso' or '#skincareroutine']"
---

# Find and shortlist creators

Searching uses Hermoso credits; saving and updating the shortlist is free. Nothing is sent to any creator from here.
Hermoso gives public counts with no rating and no order by any number: the list is alphabetical, and who goes on the
shortlist, and who is contacted, is the user's choice.

## Before you start
- This plugin connects the Hermoso Creators & Affiliates server
  (`https://app.hermoso.ai/mcp?tools=directory-creators`). The first time one of its tools runs, sign in with your
  Hermoso account in the browser page that opens (in Claude Code, `/mcp` and then `hermoso-creator-campaigns`). No
  account yet: create one free at https://app.hermoso.ai.
- `get_brand` gives the saved brand (what it sells, its audience), and `hermoso_credits` the balance, both free.

## Procedure
1. **Agree the niche.** Use the words creators put in captions and hashtags, not the brand's own category name.
   Ask which platforms matter and any minimum the user wants ("at least 20k average views").
2. **Search**: `find_creators` with `niche`, and `platforms`, `minAvgViews` or `minEngagement` when the user gave
   them. Pass `get_cost` first to quote a large search. Each row has the handle, platform, posts found for the
   niche, the median views and likes of those posts, and sample posts; the first rows also carry followers and the
   public profile details the creator lists (bio link, business email or category). The reply says how many creators
   were found; `offset` gives the next page.
3. **Show the list as returned**, alphabetical by handle: a table of handle, platform, median views, median likes,
   followers, posts found for the niche, and one sample post link. Report the counts only; do not add a rating, a
   verdict or an order by results. To narrow the list, search again with the minimum the user names.
4. **Save the ones the user names**: `save_to_swipefile` with `collection` (for example "Creators: home espresso")
   and `items` set to the creator rows the user named, as the search returned them. Saving again moves a row rather
   than duplicating it.
5. **Track outreach**: `list_swipefile` shows the saved creators with their key (for example tiktok:handle) and
   status. `update_saved_creator` with `key`, and `status` and/or `note` (deal terms, rate, what was sent), when
   the user tells you what happened. A note replaces the previous one.

## Notes
- Report views and likes as returned. A number the platform hides is "not shown", never zero.
- Contact details are only what the creator published. Do not look for or guess private ones.
- When the user is ready to pay creators for posts, hand off to run-creator-campaign; its invite links can take
  these saved rows directly.
