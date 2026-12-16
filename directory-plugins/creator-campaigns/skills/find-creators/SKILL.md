---
name: find-creators
description: >-
  Find creators for a brand with Hermoso: search organic TikTok, Instagram Reels and YouTube for a niche, list the
  creators who post about it with the public numbers each platform reports (posts found, median views and likes,
  engagement, followers), sorted by the number the user picks, save the ones the user chooses to a shortlist, and
  track outreach (new, contacted, replied, booked, passed). Use when the user asks "find creators in <niche>", "who
  posts about <niche>", "build me an influencer shortlist", or "mark @handle as contacted". NOT for: running the
  campaign itself (use run-creator-campaign).
argument-hint: "[a niche, product category or hashtag, e.g. 'home espresso' or '#skincareroutine']"
---

# Find and shortlist creators

Searching uses Hermoso credits; saving and updating the shortlist is free. Nothing is sent to any creator from here.
Hermoso shows public numbers and computes no rating of a creator: who goes on the shortlist, and who is contacted,
is the user's choice.

## Before you start
- This plugin connects the Hermoso Creators & Affiliates server
  (`https://app.hermoso.ai/mcp?tools=directory-creators`). The first time one of its tools runs, sign in with your
  Hermoso account in the browser page that opens (in Claude Code, `/mcp` and then `hermoso-creator-campaigns`). No
  account yet: create one free at https://app.hermoso.ai.
- `get_brand` gives the saved brand (what it sells, its audience), and `hermoso_credits` the balance, both free.

## Procedure
1. **Agree the niche.** Use the words creators put in captions and hashtags, not the brand's own category name.
   Ask which platforms matter, any minimum the user wants ("at least 20k median views"), and which number to sort
   by: median views (`medianViews`, the default), median likes (`medianLikes`), engagement rate (`engagementRate`),
   followers (`followers`) or posts found for the niche (`postsInNiche`).
2. **Search**: `find_creators` with `niche`, `sortBy` set to the number the user chose, and `platforms`, `limit`,
   `minAvgViews` or `minEngagement` when the user gave them. Pass `get_cost` first to quote a large search. Each
   row has the handle, platform, posts found for the niche, median views and likes, engagement rate and sample
   posts; the first rows also carry followers and the public profile details the creator lists (bio link, business
   email or category).
3. **Show the list as returned**: a table of handle, platform, median views, median likes, engagement, followers,
   posts found for the niche, and one sample post link, in the order the user chose. Report the numbers only; do
   not add a rating, a verdict or an order of your own. For another order, search again with another `sortBy`, or
   sort the table by the column the user names.
4. **Save the ones the user picks**: `save_to_swipefile` with `collection` (for example "Creators: home espresso")
   and `items` set to the creator rows the user named, as the search returned them. Saving again moves a row rather
   than duplicating it.
5. **Track outreach**: `list_swipefile` shows the saved creators with their key (for example tiktok:handle) and
   status. `update_saved_creator` with `key`, and `status` and/or `note` (deal terms, rate, what was sent), when
   the user tells you what happened. A note replaces the previous one.

## Notes
- Report views and engagement as returned. A number the platform hides is "not shown", never zero.
- Contact details are only what the creator published. Do not look for or guess private ones.
- When the user is ready to pay creators for posts, hand off to run-creator-campaign; its invite links can take
  these saved rows directly.
