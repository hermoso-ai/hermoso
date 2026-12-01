# Hermoso for GitHub Copilot

Launch tasks that start from the repository you are working in. Copilot reads the code, README, changelog, release
notes, package metadata and the site's HTML, then writes or fixes files in the repo. The Hermoso service is used only
for the optional steps a coding agent cannot do alone (generating an image, looking up the ads a named company runs,
posting to the user's own social accounts), and every one of those that costs credits is priced first and runs only
after the user agrees to the price.

Maintained by Hermoso AI, the company that runs the Hermoso service.

## Skills

| Skill | What it does in the repo | Hermoso steps |
| --- | --- | --- |
| `social-meta-audit` | Finds where the framework renders `<head>` (Next.js, Astro, Nuxt, SvelteKit, Vite, Hugo, Jekyll, Docusaurus, plain HTML), checks every public page's `og:`, `twitter:`, canonical and favicon tags, and fixes them in the framework's own idiom. | None. Free and local. |
| `social-preview-images` | Makes the 1200x630 social card, the X card image, an SVG favicon and the apple-touch icon from the project's own name, colours, fonts and logo, saves them in the static folder and wires the tags. Free routes: a Next.js `opengraph-image` route, or an SVG card rasterised with a tool already on the machine. | Optional: one AI background picture (`generate_image`), quoted first. |
| `release-launch-posts` | Reads a GitHub release, CHANGELOG entry or merged PRs and writes an X thread, a LinkedIn post, a Bluesky post and a community announcement to `launch/<version>.md`, each claim linked to its PR or commit. | Optional: schedule to the user's connected accounts. Free, except X posts, which are priced with a dry run first. |
| `store-listing-copy` | Reads the iOS / Android / Expo / Flutter source and writes App Store and Google Play listing text into fastlane's `metadata/` folders, with every field counted against the store's limit, plus a screenshot plan with capture commands. | Optional: a Play feature graphic background (`generate_image`), quoted first. |
| `ad-copy-from-code` | Builds a claim sheet from the README, docs, pricing config and code, then writes Google, Meta, LinkedIn and X ad copy where every line names the claim it uses, saved to `marketing/ads/`. | Optional: the live ads of competitors the user names (`pull_competitor_ads`, `research_ads`) and an ad image (`generate_image`), each quoted first. |

## How paid steps work

Reading the repository and writing text are done by Copilot and never call Hermoso. Publishing and scheduling to
the user's own channels cost no credits, except posting to X, which X charges per post.

Every Hermoso tool that costs credits accepts three arguments, and the skills use all three:

1. `"get_cost": true` returns the price in credits. Nothing runs and nothing is charged.
2. Copilot tells the user the price and waits for a yes, unless the user has said in the conversation to go ahead
   with paid steps without asking.
3. The call runs with `"expected_credits"` set to the quoted price and an `"idempotency_key"`. If the price changed,
   the server refuses the call without charging. Retrying with the same key returns the first result and never
   charges twice.

An X post or thread is priced with `post_to_x` and `"dryRun": true`, which posts nothing.

## Install

```bash
copilot plugin install hermoso-ai/hermoso:copilot-plugin
```

The plugin contains `plugin.json`, the five skills above, and `mcp.json`, which connects the hosted Hermoso MCP server
at `https://app.hermoso.ai/mcp` (Streamable HTTP). The first Hermoso tool call opens a browser sign-in (OAuth 2.1);
there is no API key to paste. The free skill `social-meta-audit`, and the free steps of the others, work without a
Hermoso account. The optional Hermoso steps need one.

The MCP server also offers Hermoso's other tools (ad research, image and video generation, publishing and ad
management on the user's own accounts). Each of them that costs credits takes the same `get_cost` argument.

## Requirements and limits

- GitHub Copilot CLI, or another host that installs Agent Plugins with skills and MCP servers.
- `gh` and `git` for `release-launch-posts`; `curl` to save generated files into the repo.
- Rasterising an SVG to PNG uses a tool already on the machine (`resvg`, `rsvg-convert`, ImageMagick, Inkscape, or a
  `sharp` / `playwright` / `puppeteer` dependency). The skills ask before installing anything.
- Posting needs the channel connected in Hermoso first. Hermoso posts only to accounts the user connected.
- Generated images are made by AI models that Hermoso runs. Text on social cards and feature graphics is set by
  code, not by the model.

## Privacy and security

- What leaves the machine: only the arguments of Hermoso tool calls the user approves (an image prompt, a company
  name, the text of a post, a file the user chose to attach). The skills never upload the repository.
- Sign-in is OAuth in the browser; no credential is stored in this plugin or in the user's repository.
- See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md), and Hermoso's
  [privacy policy](https://hermoso.ai/privacy) and [terms](https://hermoso.ai/terms).

## Support

- Email: hello@hermoso.ai
- Docs: https://hermoso.ai/docs/mcp/
- Issues: https://github.com/hermoso-ai/hermoso/issues

## License

MIT. See [LICENSE](LICENSE).
