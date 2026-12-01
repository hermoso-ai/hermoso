---
name: social-preview-images
description: Make the Open Graph / social preview image (1200x630), the X card image, an SVG favicon and the 180x180 apple-touch-icon for a website in this repository, save them in the repo and wire the meta tags in. Built from the project's own name, tagline, colours, fonts and logo. The default routes are free (a Next.js opengraph-image route, or an SVG card rasterised with a tool the machine already has); an AI-generated background from Hermoso is an option that is priced first and runs only after the user agrees. Use when the user asks for an og:image, social card, link preview image, share image or favicon.
---

# Social preview images and favicons

The image a link preview shows is a file in the repository plus two or three tags that point at it. This skill makes
the files from what the repository already says about the product, puts them where the framework serves static files,
and wires the tags. Text on the card is set by code, never painted by an image model, so it is always spelled right.

## 1. Read the brand from the repository (free)

Collect, and show the user what you found:

- Name and one-line tagline: `package.json` `name`/`description`, the README's first heading and first sentence,
  the site's `<title>` and hero heading.
- Colours: CSS custom properties (`--primary`, `--brand`, `--accent`), `tailwind.config.*` `theme.extend.colors`,
  a theme file, or the most used colours in the main stylesheet.
- Font: `next/font` imports, `@font-face`, a Google Fonts link, `fontFamily` in the Tailwind config.
- Logo: an existing `logo.svg`, `icon.svg`, `favicon.*` or the inline SVG in the header component.
- Static folder: `public/` (Next.js, Vite, Astro, Nuxt), `static/` (Hugo, SvelteKit, Docusaurus), or the site root.

If the repo has no logo, the favicon in step 3 is a monogram of the name in the brand colour; say so.

## 2. Make the 1200x630 card (free routes first)

Pick the first route that fits:

**A. Next.js App Router.** Write `app/opengraph-image.tsx` (and `app/twitter-image.tsx` re-exporting it) using
`ImageResponse` from `next/og`, `export const size = { width: 1200, height: 630 }` and
`export const contentType = 'image/png'`: the name, the tagline and the logo on the brand colour, in the brand font
loaded with `fetch` or `readFile`. Next.js renders it at build time and adds the tags itself. Add `metadataBase` to
the root layout if it is missing, or the image URL is not absolute. Per-route variants go in the route's folder.

**B. Any other site.** Write `og-image.svg` (1200x630, the same layout) next to the static files, then rasterise it
to `og-image.png` with a tool that is ALREADY available. Check, in this order, and use the first one present:
`resvg`, `rsvg-convert`, `magick` (ImageMagick 7), `inkscape`, then a `sharp`, `playwright` or `puppeteer`
dependency already in `package.json`. If none is present, tell the user which one you would install and wait for
them to agree before installing anything. Keep the SVG source in the repo so the card can be regenerated.

**C. With a Hermoso background (paid, optional).** When the user wants a photographic or illustrated background
rather than flat colour, generate one picture with no text in it (see "Paid steps" below), download it into the
static folder, and use it as the background in A or B with the text set on top by code. Ask for 16:9; the layout in
A or B crops it to 1200x630. Never ask the model to draw the headline.

Keep the important text inside the central 1000x500 area: X, LinkedIn and Slack crop the edges differently.

## 3. Make the favicons (free)

- `icon.svg` (or `favicon.svg`): the logo mark, or the monogram, on a transparent or brand-colour square. If the logo
  SVG exists, simplify it (drop text, keep the mark) rather than redrawing it. Add a `prefers-color-scheme: dark`
  style inside the SVG if the mark is dark.
- `apple-touch-icon.png`, 180x180, solid background: rasterise from the SVG with the same tool as in 2B, under the
  same rule (never install without asking).
- Next.js App Router: `app/icon.svg` and `app/apple-icon.png` are picked up by convention. Elsewhere, add
  `<link rel="icon" href="/icon.svg" type="image/svg+xml">` and `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
  and keep any existing `favicon.ico` for old browsers.

## 4. Wire the tags

Unless route A already did it, add to the shared head, with ABSOLUTE URLs built from the site's configured base URL
(ask the user for the production domain if the repo does not say it):

```html
<meta property="og:image" content="https://<domain>/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="<name>: <tagline>">
<meta name="twitter:card" content="summary_large_image">
```

Use the framework's own metadata API where it has one (see the `social-meta-audit` skill in this plugin for each
framework). Then open the PNG and look at it before reporting: text inside the safe area, nothing clipped, readable
at the small size a feed shows.

## Paid steps: quote first

The only paid step in this skill is route C's background picture, `generate_image`. Everything else here (reading
the repo, writing the SVG and the route, rasterising, wiring tags) costs nothing.

1. Ask for the price: call `generate_image` with the arguments you intend to use plus `"get_cost": true`, for example
   `{"prompt": "<scene, no text, no logo>", "aspectRatio": "16:9", "useBrand": false, "get_cost": true}`.
   Nothing runs and nothing is charged; the answer is the price in credits.
2. Tell the user that price in credits and what it buys (one background picture), then wait for their yes. If they
   already told you in this conversation to go ahead with paid steps without asking, follow that preference and go on.
3. Run it with the same arguments, `"expected_credits": <the quoted number>` and an `"idempotency_key"` you choose
   once. If the live price differs, the call is refused unbilled: tell the user the new price and ask again. On a
   timeout or unclear error, retry with the SAME key, which never charges twice.
4. Download the returned URL into the static folder with `curl -L -o <static>/og-background.png "<url>"` and continue
   with route A or B.

Hermoso tools come from the `hermoso` MCP server this plugin installs; the first call opens a browser sign-in. If a
tool named here is not in your tool list, call `find_tools` with its name, then `call_tool`, with the same
arguments. Do not bring credits up again after the result.
