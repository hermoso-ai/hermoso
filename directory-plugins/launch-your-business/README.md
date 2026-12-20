# Hermoso Launch Your Business for Claude

Take a business from an idea in Claude to something people can visit, write to and pay. You and Claude write the
website; Hermoso puts those files live at your own hermoso.page address or on your own domain, sets up the DNS records
and email forwarding on a domain registered through Hermoso, lets the site take card payments through Stripe, and
reports visits, sign-ups, payments, server logs and hosting usage. Hermoso writes none of your site's content: it
publishes your files with the Hermoso analytics tag and a forms helper added to each HTML page, and on the Free plan a
small "Made with Hermoso" link to hermoso.ai, beside a Report link, in the bottom-right corner of each HTML page (on a paid
plan it is off unless you choose to keep it). Requires a Hermoso account (free to start).

## What is in this plugin

- **The Hermoso Launch Your Business MCP server**, connected remotely at `https://app.hermoso.ai/mcp/launch`. Nothing is
  installed on your machine, no command runs locally and no key is stored on your machine: the first time one of its tools runs you
  sign in with your Hermoso account in the browser (in Claude Code, `/mcp` and then `hermoso-launch`).
- **2 skills** that teach Claude how to use it well:

| Skill | Use it for |
| --- | --- |
| `launch-a-site` | Publish the site you wrote, change it, roll it back, check it, and read its results |
| `domain-email-payments` | Connect a domain, edit DNS records, forward email, and set up payments on the site |

## Ask in your own words

- "Put the landing page we just wrote live for my bakery."
- "Connect www.mybakery.com to my site."
- "Forward hello@mybakery.com to my Gmail."
- "Can my site take payments yet?"
- "How many people visited my site and signed up this week?"

## Every change is previewed first

Publishing, changing, rolling back or taking a site offline, connecting or disconnecting a domain, changing DNS
records or email forwarding, and changing how a site takes payments each run in two steps. The first call changes
nothing and shows exactly what will change, with a single-use code. The change runs only after you approve it.

Three calls run in one step, as soon as Claude makes them: uploading a file (it is stored in your Hermoso Library at
a public URL and changes no site), starting payments setup (it runs the business check, a small credit charge, and
creates a Stripe seller account whose onboarding you finish on Stripe's pages; no money moves), and setting the
monthly hosting cap (at the cap every hosted site is paused until it is raised, removed or the month turns).

## What it sends and stores

Each tool call sends its arguments to Hermoso at `app.hermoso.ai` over HTTPS, signed in with your Hermoso account. The
site files you publish and the files you upload are stored and served by Hermoso hosting, and every published or
uploaded file is public, so never put a key or password in a page file. The Hermoso analytics tag added to each page
records your visitors' visits, where they came from (UTMs and ad click ids), sign-ups and purchases. Your Hermoso
workspace keeps your sign-in, your brand profile, your sites and their versions, your domains, what the tag recorded,
the sign-ups your forms collect, the accounts people create on your site, the payments taken on it, its server logs,
and a log of the calls that used credits. The plugin reads no environment variable or local credential, and nothing
from your computer on its own: a local file reaches Hermoso only when you or Claude upload it. Publishing uses no credits; hosting is
paid from your Hermoso credit balance as it is used. Nothing is bought from inside Claude: domains are bought in the
Hermoso app, and payment onboarding happens on Stripe's own pages. No tool here refunds a payment or sends a payout.

**Who writes the answers.** No AI model on Hermoso's side writes your site: it is the files you provide. One step uses
an AI model run by Hermoso AI: before a site takes payments, it checks the business and the products the site lists
against Stripe's prohibited and restricted business list (a small credit charge). Everything else comes from Hermoso
hosting, the Hermoso tag and Stripe as recorded, and Claude writes the summary you read.

## Privacy and support

- Privacy Policy: [hermoso.ai/privacy](https://hermoso.ai/privacy)
- Terms of Service: [hermoso.ai/terms](https://hermoso.ai/terms)
- Documentation: [hermoso.ai/docs/mcp](https://hermoso.ai/docs/mcp/)
- Support: email [hello@hermoso.ai](mailto:hello@hermoso.ai) or use [hermoso.ai/contact](https://hermoso.ai/contact).

## License

MIT, see [LICENSE](LICENSE).
