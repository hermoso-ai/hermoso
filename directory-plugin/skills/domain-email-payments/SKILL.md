---
name: domain-email-payments
description: >-
  Connect a domain to a site hosted on Hermoso, manage DNS records and email forwarding on a domain registered through
  Hermoso, and set up payments on the site through Stripe. Use when the user says "connect my domain", "is my domain
  working yet", "add a TXT record", "forward hello@ to my Gmail", "can my site take payments", or "set up payments".
  NOT for: publishing or changing the site itself (use launch-a-site). Buying a domain is done in the Hermoso app.
argument-hint: "[the domain or the payment question, e.g. 'connect www.mybakery.com to my-bakery']"
---

# Domain, email and payments

Nothing on this connection buys or renews a domain, charges a card, refunds a payment or sends a payout. Domains are
bought in the Hermoso app, and payment onboarding happens on Stripe's own pages.

## How the server confirms a change
Connecting or disconnecting a domain, adding, changing or deleting a DNS record, changing email forwarding,
starting payments and changing how a site takes them each run in two steps. The first call changes nothing and returns a preview of
exactly what will change, with a single-use confirmation code. Show the preview to the user, and after their yes call
the same tool again with the same arguments plus `confirmationCode`. In a client that supports confirmation forms the
server asks the user in a form instead.

## Before you start
- This plugin connects the Hermoso Launch Your Business server (`https://app.hermoso.ai/mcp/launch`). The first time
  one of its tools runs, sign in with your Hermoso account in the browser page that opens (in Claude Code, `/mcp` and
  then `hermoso-launch`).
- `list_pages` names the sites, and `list_domains` lists the domains the account registered through Hermoso.

## A domain the user already owns
1. `connect_domain` with the site `name` and a `hostname` such as www.mybakery.com (a bare root domain cannot take the
   record; the user redirects it to www at their DNS host).
2. The reply names one CNAME record. Give it to the user to add at their DNS host, exactly as written.
3. `domain_status` says whether the record is found, the certificate is being issued, or the site is live there.
4. `disconnect_domain` stops it (the call needs `confirm` true); the hermoso.page address keeps working.

## A domain registered through Hermoso
- `find_domain` checks whether a name is free and its price; it buys nothing.
- `list_dns_records` shows the records; `set_dns_record` adds one (a TXT to verify a service, MX for a mail provider,
  a CNAME or A record for another tool) or changes one by `id`; `delete_dns_record` removes one (needs `confirm` true).
  Records that serve the site or the email forwarding are refused.
- `set_email_forwarding` with an `alias` (hello, or * for every address) and `to` (the user's own email address) forwards
  mail. The owner of that address confirms once by email before it starts. `remove` true with `confirm` true stops it.

## Payments on the site
1. `payments_status` says whether Hermoso Payments is ready, what Stripe still needs and the fee and payout terms.
   Read it first and tell the user the terms as written.
2. If it is not set up: `start_payments_onboarding` with the `country` the business is registered in. An AI model run
   by Hermoso AI checks the business against Stripe's prohibited and restricted list (a small credit charge), and the
   reply carries Stripe's own onboarding link. The user opens it and enters identity and bank details with Stripe; never
   ask for them in the chat.
3. `set_site_payments_mode` picks how one site takes payments: `hermoso` (Hermoso Payments) or `own` (the owner's own
   Stripe account, whose key is saved in the Hermoso app, never in the chat or a page file).
4. `list_site_payments` lists what customers paid. Refunds and payouts are handled in the Hermoso app.
