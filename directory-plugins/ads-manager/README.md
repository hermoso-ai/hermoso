# Hermoso Ads Manager for Claude

Build and run the campaigns on your own Meta (Facebook and Instagram), Google Ads and TikTok ad accounts from Claude:
campaigns, ad sets and ad groups, ads, keywords and budgets, switching them on and off, and deleting what you no longer
need. Every campaign, ad set, ad group and ad is created paused, so nothing spends until you switch it on. Requires a
Hermoso account (free to start) and your ad accounts connected in the Hermoso app.

It manages campaigns you own and pay the platform for. It does not serve, sell or place advertising, and it puts no ads
or sponsored content into anything Claude says.

## What is in this plugin

- **The Hermoso Ads Manager MCP server**, connected remotely at `https://app.hermoso.ai/mcp/ads-manager`. Nothing is
  installed on your machine, no command runs locally and no key is stored on your machine: the first time one of its tools runs you
  sign in with your Hermoso account in the browser (in Claude Code, `/mcp` and then `hermoso-ads-manager`).
- **2 skills** that teach Claude how to use it well:

| Skill | Use it for |
| --- | --- |
| `build-a-campaign` | Build a campaign, ad set or ad group and ads on Meta, Google Ads or TikTok, paused, from creative you supply |
| `run-live-campaigns` | Switch campaigns on or off, change budgets, edit ads, and delete what you no longer need |

## Ask in your own words

- "Build a Meta traffic campaign for our spring menu with this photo, $20 a day, Toronto only, and keep it paused."
- "Set up a Google search campaign for 'croissant delivery toronto' with three ads."
- "Pause every TikTok campaign on my account."
- "Raise the budget on my best Meta campaign to $40 a day."
- "Delete the test ad group I made yesterday."

## Every change is previewed first

Creating anything, switching a campaign, ad set, ad group, ad or keyword on or off, changing a budget, editing, and
deleting each run in two steps. The first call changes nothing and shows exactly what will change, with a single-use
code; switching something on says in plain words that it starts real spend. The change runs only after you approve it.

## What it sends and stores

Each tool call sends its arguments to Hermoso at `app.hermoso.ai` over HTTPS, signed in with your Hermoso account, and
Hermoso makes the matching call to Meta, Google Ads or TikTok with the connection you made in the Hermoso app. Your
Hermoso workspace keeps your sign-in, your brand profile, your ad-account connections and the files you upload. The
plugin reads no environment variable or local credential, and nothing from your computer on its own. Managing campaigns uses no
Hermoso credits. Your ad spend is billed by Meta, Google or TikTok directly to your own ad account; no tool here charges
a card, funds an ad account or changes billing.

**Who writes the answers.** Hermoso builds and changes campaigns exactly as the tool call says; no AI model on Hermoso's
side writes your ads, picks your audience or decides your budget. The creative is what you supply, the objects and
numbers come from Meta, Google Ads and TikTok as they report them, and Claude writes the summary you read.

## Privacy and support

- Privacy Policy: [hermoso.ai/privacy](https://hermoso.ai/privacy)
- Terms of Service: [hermoso.ai/terms](https://hermoso.ai/terms)
- Documentation: [hermoso.ai/docs/mcp](https://hermoso.ai/docs/mcp/)
- Support: email [hello@hermoso.ai](mailto:hello@hermoso.ai) or use [hermoso.ai/contact](https://hermoso.ai/contact).

## License

MIT, see [LICENSE](LICENSE).
