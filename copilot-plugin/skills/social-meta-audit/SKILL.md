---
name: social-meta-audit
description: Audit and fix the social sharing tags of a website in this repository (og:title, og:description, og:image, og:url, og:type, twitter:card and friends, canonical links and favicons) in the framework's own idiom, then report each page before and after. Use when the user asks why a link preview looks wrong, wants Open Graph or Twitter card tags added or checked, or is about to launch a site. Runs entirely in the repository; makes no Hermoso calls and costs nothing.
---

# Social meta tag audit

Link previews on X, LinkedIn, Slack, iMessage and Facebook are built from a handful of tags in each page's `<head>`.
This skill finds where this repository produces those tags, checks every public page, and fixes what is missing or
wrong in the code, in the way the framework expects. It needs no account and makes no network call except the
optional check in step 6.

## 1. Find how the site renders its head

Identify the framework from the repository before changing anything:

| Signal in the repo | Where head tags live |
| --- | --- |
| `next.config.*` with an `app/` directory | `export const metadata` or `generateMetadata()` in `layout.tsx` / `page.tsx`; `opengraph-image.*` and `twitter-image.*` files are picked up by convention |
| `next.config.*` with a `pages/` directory | `next/head` in `_app`, `_document` or each page |
| `astro.config.*` | a shared layout's `<head>`, usually `src/layouts/*.astro` |
| `nuxt.config.*` | `app.head` in the config, `useHead()` / `useSeoMeta()` in pages |
| `svelte.config.*` (SvelteKit) | `<svelte:head>` in `+layout.svelte` / `+page.svelte` |
| `vite.config.*` with a single `index.html` | that `index.html` (a single-page app serves one head to crawlers) |
| `hugo.toml` / `config.toml` with `layouts/` | `layouts/partials/head.html` or the theme's head partial |
| `_config.yml` (Jekyll) | `_includes/head.html`, or the `jekyll-seo-tag` plugin |
| `docusaurus.config.*` | `themeConfig.image` and `metadata` |
| plain `*.html` files | each file's `<head>` |

If several apply (a marketing site and an app in one repository), ask which site the user means. Change the shared
layout, never every page by hand, unless the pages really have no shared head.

## 2. List the pages to check

Collect the public routes: the router's page files, the sitemap if the repo builds one, or the HTML files. Skip
admin, auth, API and error routes unless the user asks for them.

## 3. Check each page against this list

Report a page as failing a line only when the rendered head would really be wrong:

- `og:title` and `<title>`: present, specific to the page, not the bare site name on every page. 60 characters or
  fewer reads in full in most previews.
- `og:description` and `<meta name="description">`: present, about 110 to 160 characters, not a duplicate of
  another page's.
- `og:image`: an ABSOLUTE `https://` URL (a relative path is the most common reason a preview shows no image),
  1200x630 for a large card, PNG or JPEG (crawlers do not render SVG). `og:image:width`, `og:image:height` and
  `og:image:alt` alongside it.
- `og:url` and `<link rel="canonical">`: absolute, the page's own URL, and the same as each other.
- `og:type` (`website` for most pages, `article` for posts) and `og:site_name`.
- `twitter:card` set to `summary_large_image` when the page has a wide image. X falls back to the `og:` tags for
  title, description and image, so a `twitter:title` that only repeats `og:title` is optional, not a failure.
- A favicon: `<link rel="icon">` (an SVG icon works in current browsers), plus `apple-touch-icon` at 180x180.
- No `noindex` on a page that is meant to be shared, and no `og:` tag duplicated with two different values.

Read the files that define the base URL (`metadataBase`, `site` in the Astro config, `baseURL` in Hugo, an env var
such as `NEXT_PUBLIC_SITE_URL`) so absolute URLs are built from the real domain. If none exists, ask the user for
the production domain; do not guess one.

## 4. Fix in the framework's idiom

Make the smallest change that fixes the most pages, usually in the shared layout (for example `app/layout.tsx`,
`src/layouts/Base.astro`, `layouts/partials/head.html` or `index.html`) plus a per-page override for title,
description and image. Use the framework's own API (for example `metadataBase` and `openGraph.images` in Next.js,
`useSeoMeta` in Nuxt) rather than raw tags pasted into a component. Keep existing values the user wrote unless they
are wrong; when one is wrong, say what it was and why.

If a page has no image to point `og:image` at, leave a clear TODO and tell the user; the `social-preview-images`
skill in this plugin makes one.

## 5. Report

Give a table with one row per page: path, what was missing or wrong, what changed, and the file it changed in. List
anything left for the user (a domain to confirm, an image to make).

## 6. Optional: check the built output

If the project builds locally, build it and read the generated HTML of two or three pages to confirm the tags are in
the served head, with absolute URLs. A single-page app that sets tags in JavaScript only after load will not show
them to link crawlers; say so if that is the case and suggest prerendering or server rendering for the shared pages.
Do not install anything to do this without asking.
