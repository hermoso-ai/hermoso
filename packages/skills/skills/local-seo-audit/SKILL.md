---
name: local-seo-audit
description: Audit a local business's whole Google and Bing presence from the accounts it has connected (Google Business Profile, Search Console, Bing Webmaster, Google Analytics) and hand back a ranked action list in a Google Sheet, plus a monthly report. Use when the user asks for a local SEO audit or how to rank better locally; it reads real account data through APIs and changes nothing without the user's yes.
---

# Local SEO audit

Most local SEO checklists tell an assistant to open a browser, log into five dashboards and export CSVs. You do
not need to. Hermoso reads the business's own Google Business Profile, Search Console, Bing Webmaster and Google
Analytics accounts directly, so every finding below comes from the account itself, with the number and where it
came from. The output is one ranked list of things to fix, sorted by impact, written to a Google Sheet.

Every change to a public listing (the profile, a review reply, a post, an answer) is proposed first and only made
after the user says yes to that exact change.

## Before you start: what is connected

Call `list_connectors`. The audit uses whatever is there and says plainly what each missing piece would add:

| Connector | What it adds to the audit |
|---|---|
| Google Business Profile | the listing, categories, reviews, posts, questions, calls and direction requests, the words people searched |
| Google Search Console | the real search terms that reach the site, positions, which pages win, whether a page is indexed |
| Bing Webmaster Tools | Bing search terms and crawl problems (Bing's index is what several AI search assistants read) |
| Google Analytics | which landing pages turn visitors into calls, bookings and sales |
| Google Drive | the Sheet the action list is written to |

A connector that is not connected is reported as **not read**, never as zero. Point the user at connecting it and
carry on with the rest. If several listings or sites are shared with the account, ask which one
(`list_business_locations`, `list_search_console_sites`, `list_bing_webmaster_sites`) and never guess.

## Where these tools run
The stages are written for hosted Hermoso (`HERMOSO_API_KEY`, MCP at `https://app.hermoso.ai/mcp`) and use its tool
names. With only the open `@hermoso/mcp` server:
- Open, same name: `get_brand`, `find_competitors`, `competitor_teardown`, `remember`, `list_memory` and
  `schedule_post` (its `targets` with `channel: "google_business"`).
- Open, different name: `list_search_console_sites` and `search_console_url_inspection` are
  `analytics_search_console` (`view: "sites"`, `view: "inspect_url"`); `search_console_performance` is
  `search_console_report`; the Bing reads are `bing_webmaster_report` with an `area` (`sites` for
  `list_bing_webmaster_sites`, `queries` for `bing_webmaster_query_stats`, `crawl` for `bing_webmaster_crawl`,
  `traffic` for `bing_webmaster_traffic`, `keywords` for `bing_webmaster_keywords`); `submit_indexnow` is
  `indexnow_submit`; `analytics_report` is `ga4_report`; `post_to_google_business` is `publish_post` with
  `channel: "google_business"`.
- Hosted only: `list_connectors`, the Business Profile tools (`list_business_locations`, `get_business_location`,
  `google_business_account`, `business_google_updated`, `list_business_categories`, `list_business_attributes`,
  `list_google_business_questions`, `list_google_business_posts`, `list_google_business_reviews`,
  `google_business_search_keywords`, `google_business_insights`, `update_business_location`,
  `reply_to_google_business_review`, `answer_google_business_question`), `list_analytics_properties`,
  `google_ads_keyword_ideas`, `submit_search_console_sitemap` and the Sheets tools (`create_sheet`,
  `manage_sheet_tabs`, `update_sheet`, `read_sheet`, `append_to_sheet`). Without them, the audit reads what the
  open tools reach and puts the action list in the chat.

## Stage 1. Business context, gathered once

Read before you ask. Most of what a checklist would make the user type is already in their accounts:

- `get_business_location`: name, address, website, primary and secondary categories, description, hours, service
  area. `google_business_account`: can this login actually edit the listing. `business_google_updated` with the
  listing's `locations/{id}`: anything Google or the public changed on top of what the business set.
- `get_brand`: what Hermoso already knows (what they sell, audience, voice, competitors).
- `find_competitors` with the website's domain when no competitors are saved (it runs a model call).
- Then ask, in one message, only what is still missing: the 3 to 5 services that bring in the most revenue, the towns
  or areas they want customers from, and anything they have already tried.

Save the lasting facts with `remember` (category "Brand"): money services, target areas, the competitor names.
Never save a phone number or an email address. Next month's report starts from these instead of asking again.

## Stage 2. Who shows up for the money searches

For each money service and area, search it the way a customer would ("emergency plumber Austin") with a web search
tool (your own, or the server's search tool if it has one). Say how many searches you will run. Note who ranks, and
whether the business appears at all.

Be honest about the limit: no connected API reads OTHER businesses' Google Business Profiles (their categories,
attributes, photos or review counts). If the user wants that comparison, ask them to note the top three
competitors' primary category from Google Maps, or work from the category list in Stage 3. For the competitors'
ads, `competitor_teardown` shows the angles they pay to run.

## Stage 3. The listing itself

- **Categories.** The primary category is one of the strongest local ranking signals. Run
  `list_business_categories` (regionCode required, `filter` with each money service, `view: "FULL"`) and look for
  categories that match services they really offer but have not added. A category for a service they do not
  offer is a suspension risk, not a win.
- **Attributes.** `list_business_attributes` with `locationName` returns what THIS listing can set (payment types,
  accessibility, service options, "online appointments" and so on). The API does not say which ones are already
  switched on, so list the ones that fit and ask the user to tick them in their Business Profile.
- **Description.** Up to 750 characters, and only the first part shows before "more". Plain words: what they do,
  for whom, where, why choose them. No links, no amounts of money, no promotions, no stuffed keywords. Draft a new one
  in the brand's voice using the words people actually searched (Stage 5).
- **Hours, website, service area.** Check special hours for upcoming holidays, that the website points to the
  right page, and that the service area matches the target areas.
- **Questions.** `list_google_business_questions`: every unanswered question reads as "this business does not
  reply". Draft answers.
- **Photos.** Not readable through the API. Ask how many photos are on the listing and when the last one was
  added; recommend new real photos of work, team and premises each month.
- **Posts.** `list_google_business_posts`: when was the last post, how often they post, what they post about.
  A listing that has not posted in a month looks quiet. Propose a weekly plan (offers, finished jobs, tips,
  events) with a draft for the first four.

## Stage 4. Reviews

`list_google_business_reviews` (newest first, `limit: 50`, follow `pageToken` for more). Use Google's own
`averageRating` and `totalReviewCount` for the headline, never an average you worked out from one page.

- **Velocity:** count new reviews in the last 30, 60 and 90 days from the review dates.
- **Unanswered:** list every review without a reply, worst rating first.
- **Themes:** services, staff, places and recurring complaints people mention. Praise is copy for posts and
  pages; complaints are fixes.
- **Reply plan:** draft a reply to each unanswered review in the brand's voice, answering what that person
  actually said. A generic reply under a one-star review is worse than none. Add a simple way to ask happy
  customers for a review (a short message with the review link) if velocity is low.

## Stage 5. What people searched

- `google_business_search_keywords` (`months: 6`): the words people typed before the listing appeared. Terms
  Google hides for low volume come back as an upper bound: report them as "fewer than N", never as zero.
- `google_business_insights` (`days: 90`): Search and Maps views, calls, website clicks, direction requests and
  bookings. Compare the latest 30 days with the 30 before.

## Stage 6. Search Console: gaps and money pages

`search_console_performance` with the property from `list_search_console_sites`, exact `startDate`/`endDate`
(last 3 months, then the 3 before for comparison):

- `dimensions: ["query"]`: money searches with impressions but a position between 8 and 20 are the quickest wins
  (page two to page one). High impressions with a low click rate means the page title and description need a
  rewrite.
- `dimensions: ["page","query"]`: which page Google already shows for each money search. Two pages splitting the
  same search, or a money search landing on the home page, both point to a missing or weak service page.
- **Money pages.** For each core service page (a handful, never a whole sitemap), `search_console_url_inspection`
  for index status and the canonical Google chose. Then read the page itself with your own web fetch: one clear
  heading naming the service and place, the business name, address and phone matching the listing, real proof
  (reviews, photos of real jobs), and an obvious way to call or book.

Say these three things whenever you quote the numbers: rows are the top ones, not all of them; anonymised
searches are left out, so they will not add up to the total; the latest 2 to 3 days are not final yet.

## Stage 7. Bing and IndexNow

With Bing connected: `bing_webmaster_query_stats` (mode "queries") for Bing's search terms, `bing_webmaster_crawl`
(mode "issues") for broken or blocked pages, `bing_webmaster_traffic` for the trend. Microsoft updates this data
weekly, so a flat week is not a drop. When pages are added or changed, an IndexNow ping tells Bing and the other
IndexNow engines at once; Google does not take part, so Google gets the sitemap instead. Both are in "Making the
changes" below.

## Stage 8. What turns into customers

With Google Analytics connected: `analytics_report` on the property from `list_analytics_properties`, metrics
`sessions` and `keyEvents`, dimensions `landingPage` and `sessionDefaultChannelGroup`, last 90 days. A page that
gets organic visits and no calls or bookings is a page to fix before it is a page to push.

## Stage 9. Content gaps

Put the searches from Stages 5, 6 and 7 side by side and find the ones with demand and no page that answers them.
`bing_webmaster_keywords` (mode "related", country and language required) and, when Google Ads is connected,
`google_ads_keyword_ideas` size each idea. Typical gaps: a service with no page of its own, a town they serve with
no page that shows real local work there, common questions with no answer on the site. Never propose near-copies
of one page with only the town name swapped; each page needs something true about that place.

## Stage 10. The ranked action list

One row per action, sorted by impact, then by effort:

| # | Action | Evidence (number and source) | Impact (high/medium/low) | Effort | When results show | Who does it | How |
|---|---|---|---|---|---|---|---|

"Who does it" is either **Hermoso, on your yes** (with the exact tool call in "How") or **you** (with the steps).
Put quick wins first: missing categories, unanswered reviews and questions, page-two searches, a stale posting
schedule.

With Google Drive connected, write it to a Sheet: `create_sheet` (title "Local SEO audit, <business>, <month
year>", rows = the action list with headers), then `manage_sheet_tabs` (action "add") and `update_sheet` for the
detail tabs: Reviews, Searches, Pages, Listing. Give the user the link. Without Drive, put the list in the chat.

## Making the changes, only on a yes

Show the exact change, get an explicit yes, then:

- **Listing fields:** `update_business_location` without `confirm` first. Nothing is written; it returns the
  current values so you can show before and after. Then call again with `confirm: true`. A name or address change
  also needs `confirmName` and can trigger re-verification, so recommend against it unless it is wrong.
- **Review replies:** `reply_to_google_business_review`, one at a time or as an approved batch. A reply replaces any
  existing one.
- **Posts:** `post_to_google_business` publishes immediately. Show text, photo and button first. For a weekly
  rhythm, `schedule_post` with `channels: ["google_business"]` (a photo, never a video).
- **Question answers:** `answer_google_business_question`.
- **New or changed pages:** `submit_indexnow` and `submit_search_console_sitemap`.

Attributes, photos and anything outside these tools are for the user to change in their Business Profile; give
them the steps.

## The monthly report

Run it in the first days of each month for the month just finished. Start from what `list_memory` holds and, if
there is a Sheet from last time, `read_sheet` it to see which actions were done.

1. The listing: views, calls, website clicks and direction requests (`google_business_insights`), this month
   against last month.
2. Reviews: new reviews, rating, reply rate, anything unanswered.
3. Posts published and questions answered.
4. Search: clicks, impressions and average position for the money searches (`search_console_performance`), plus
   Bing where connected.
5. Customers: organic visits and key events on the money pages (`analytics_report`).
6. What changed from last month's action list, what moved, and the next five actions.

Append the month's headline numbers as one row to a "Monthly" tab (`append_to_sheet`) so the trend builds up in
one place. Keep the report short: numbers first, then what to do next.
