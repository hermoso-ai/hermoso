# @hermoso/agent

The open-source AI marketing agent. It researches competitors and ads, makes creative, publishes and schedules posts and runs paid campaigns, using the tools of every open Hermoso package you have installed.

- **Any text model.** The model comes through `@hermoso/core` `providers.text`: the hosted Hermoso API by default (`HERMOSO_API_KEY`), or your own key with any text adapter (Anthropic, Google or OpenAI). Providers with native tool calling use it; any other provider runs through a JSON protocol.
- **Tool search.** Only a small core of tools rides in the prompt. Everything else is found with `search_tools` and stays loaded for the rest of the conversation, in a stable order so prompt caches keep hitting.
- **Approval gates.** A call that publishes, sends, spends money on an ad account or deletes is never run on the model's say-so. It becomes a pending action with an exact preview and a single-use token; only the host redeems it, once, within 15 minutes, for exactly what was shown. A `confirm: true` written by the model is ignored.
- **Memory and brand.** A brand profile (drafted from a website or a description) and durable notes ride in the system prompt on every turn.
- **Hooks.** Usage, abuse checks and audit go through `@hermoso/core` `hooks` (no-ops unless a host injects them).

```js
import { createAgent } from '@hermoso/agent';

const agent = await createAgent({ dataDir: './.hermoso' });
await agent.brand.draft({ domain: 'example.com' });

const turn = await agent.run({ message: 'Find my top 3 competitors and pull their longest-running ads' });
console.log(turn.reply);

// A gated call comes back as a card; run it only on the user's yes.
for (const card of turn.pending) console.log(card.summary);
// await agent.approve(card.token, { sessionId: turn.sessionId });
```

Hosts that can ask the user inline (a terminal) pass `approve: async (action) => boolean` instead. `autoApprove: ['spend']` pre-approves a kind.

## The tool shape

Every open package exports its tools as `getTools(options)` (or `createTools`, or `tools`) in this shape:

```js
{
  name: 'snake_case',
  description: 'what it does and when to use it',
  inputSchema: { type: 'object', properties: {}, required: [] },
  annotations: { readOnlyHint, destructiveHint, openWorldHint, spends, outward },
  group: 'research',
  core: false,                      // true: always loaded for the agent
  run: async (args, ctx) => result, // ctx: { sessionId, brand, memory, account }
  summarize: (result) => 'short text for the model',            // optional
  gate: (args) => null | { kind: 'spend' | 'outward' | 'delete' }, // optional override
}
```

Gates are derived from the name and annotations when `gate` is absent: `post_`, `publish_`, `send_`, `schedule_`, `reply_to_` and similar are outward; `delete_`, `remove_` and similar delete; activating an ads object or changing its budget spends. Creating a campaign paused, or pausing one, is a plain write.

Every open feature package exports `getTools()`: research, ads, creative, publish, email, phone, crm, analytics, commerce, creators, launch and skills. `loadOpenTools()` collects whichever are installed (an older `@hermoso/ads` or `@hermoso/publish` without `getTools` is bridged from its public functions).

## Test

```sh
npm test
```

Apache-2.0
