# Hermoso AI Ad Generator for Cursor

Make on-brand image and video ads from Cursor. Draft your brand once from your website, then ask for a finished ad,
a product photo, a thumbnail or a short video. Clone the structure of an ad that is already working, and research
the ads competitors run in the Meta ad library for ideas. Requires a Hermoso account (free to start).

## What is in this plugin

- **The Hermoso AI Ad Generator MCP server**, connected remotely at `https://app.hermoso.ai/mcp/create`. Nothing is
  installed on your machine, no command runs locally and no key is stored on your machine: the first time one of its tools runs you
  sign in with your Hermoso account in the browser.
- **A rule** (`rules/hermoso-ai-ad-generator.mdc`) that tells the agent which tool fits which ask.

## Ask in your own words

- "Make three Instagram ads for hermoso.ai."
- "Turn this product photo into a 9:16 video ad."
- "Find the longest-running Meta ads in my market and remake the best one for my brand."

## Costs

Image and video renders use Hermoso credits; `hermoso_capabilities` lists every model and its exact cost, and every
result comes back as a URL you keep.

## Support

hello@hermoso.ai · https://hermoso.ai · Privacy: https://hermoso.ai/privacy · Terms: https://hermoso.ai/terms
