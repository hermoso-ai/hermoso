---
name: ai-search-check
description: >-
  Check whether AI assistants with web search name, cite or recommend the user's brand for the questions its buyers
  ask, which competitors they name instead and which pages they cite, and follow it week by week. Use when the user asks
  "does ChatGPT recommend us", "are we in AI answers", "AI visibility", "AEO" or "GEO". NOT for: auditing or fixing a
  page (use seo-fix-pages) or writing new content (use seo-content-and-indexing).
argument-hint: "[the category or buyer questions, e.g. 'best CRM for small agencies']"
---

# AI search check

## How the server confirms a change
Setting the weekly check runs in two steps. The first call changes nothing and returns a preview with a single-use
confirmation code. Show the preview to the user, and after their yes call the same tool again with the same arguments
plus `confirmationCode`. In a client that supports confirmation forms the server asks the user in a form instead. A
code works once and expires after 10 minutes.

## Before you start
- This plugin connects the Hermoso SEO, AEO & AI Search server (`https://app.hermoso.ai/mcp/seo-ai-search`). The first time
  one of its tools runs, sign in with your Hermoso account in the browser page that opens (in Claude Code, `/mcp` and
  then `hermoso-seo`). No account yet: create one free at https://app.hermoso.ai.
- `get_brand` says which brand and website the check is for.

## Step 1. The questions
Write 5 to 10 questions a buyer would ask, in their words, without the brand's name: category questions ("best
project tool for small agencies"), problem questions and comparison questions. Show them to the user and let them edit.
Leaving the questions out has the server draft them from the brand profile.

## Step 2. Price it, then run it
`ai_search_visibility` with `dryRun` true returns the credit estimate and runs nothing. Show it, and run the check after
the user agrees. A long check returns a job to follow until it finishes.

## Step 3. Read the result honestly
Per engine: how often the brand is mentioned, recommended and cited, its average position, and the competitors named
most. Per answer: the URLs cited. Say three things plainly:
- the answers come from each engine's API and approximate what a person sees in the app;
- an engine that failed is left out of the rates, not counted as zero;
- answers vary from run to run, so one check is a reading, not a verdict.
Then list the pages AI answers cite that name competitors and not the brand, and the questions where no brand was
named at all: those are the openings.

## Step 4. Keep watching
`set_ai_search_watch` repeats the same questions every week (each weekly check uses credits at its real cost, and
`dryRun` true quotes it). `ai_search_visibility_history` shows the trend, and `search_console_performance` with
`scope` set to generativeAi shows Google's own AI Overviews numbers for the brand's site. Call a change a result only
after three readings.

## Do not
- Do not invent an answer, a citation or a rate the tools did not return.
- Do not run a large check before the user has seen the estimate.
