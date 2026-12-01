# Contributing

Pull requests are welcome, especially fixes, new platform coverage and security improvements. The project comes with
no support commitment: issues and pull requests are read and triaged as time allows.

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Report security issues privately, as described
in [SECURITY.md](SECURITY.md).

## Before you open a PR

```sh
npm install       # also installs the git hooks (tools/hooks)
npm run lint
npm test
```

- Node 22.5+, ES modules, no build step.
- Shared pieces come from `@hermoso/core` only (providers, hooks, hosted client, credentials, jobs, storage, fetchSafe).
- Fetch any URL that came from outside with `fetchSafe`, never bare `fetch`.
- Anything that spends or publishes is created paused or asks for confirmation, and reads its result back.
- Contributions are accepted under the Apache-2.0 license of this repository.

## The hermoso CLI and the root listing files

`packages/cli` (the `hermoso` npm package for hosted Hermoso), `integrations/`, and the listing files at the root
(`server.json`, `registry/`, `.claude-plugin/`, `.cursor-plugin/`, `gemini-extension.json`, `GEMINI.md`, `skills/`,
the skill links under `.agents/`, `.claude/` and `.opencode/`, `directory-plugin/`, `directory-plugins/`,
`copilot-plugin/`, `glama.json`, `assets/`, the root `Dockerfile` and their workflows) are published by the CLI's own
release, on its own version line. They are listed under `external` in `tools/scrub/allowlist.json`. Issues and pull
requests about them are welcome; an accepted change is carried into the next CLI release rather than merged here as is.

## The scrub

Every push and every CI run passes `tools/scrub/scrub.mjs`. It fails on secrets, personal contact details, internal
account ids, image and PDF metadata that names a person, and files outside the paths in
`tools/scrub/allowlist.json`. Maintainers also run it against a private list kept outside the repository; if CI
flags your PR, the report names the file and line.

Adding a new top-level path means adding it to `tools/scrub/allowlist.json` in the same PR. On the CLI release
paths (`external`) the scrub leaves out the categories a client of the hosted service needs (credits, plans, model ids,
placeholder addresses) and applies everything else.

Every package and app has a leak test (`test/scrub.test.*`, one shared helper in `tools/scrub/package-guard.mjs`)
that runs the same engine with that private list; the three satellites the creative package ships with
(`brand-extract`, `ad-templates`, `video-captions`) are scanned by `packages/creative/test/scrub.test.mjs`, and
`apps/launch` by `packages/launch/test/scrub.test.mjs`. On a fork the list is not available, so those tests print
`NOT SCANNED` and skip; a maintainer runs them before merging.

The public tree is exported without code comments: `tools/scrub/export.mjs` keeps JSDoc (`/** ... */`) and licence
headers and drops every other comment from `.js`, `.mjs`, `.cjs` and `.ts` files. JSDoc and string literals are
therefore public text, and the scrub reads them like any other line. Write the rule itself in them, not the story of
the test, run or render that taught it; the scrub refuses those stories.

## Releasing the packages to npm

The open packages (`packages/*` except `packages/cli`, and `satellites/*`) are published to npm as `@hermoso/*` from
this public tree, never from a source checkout with comments in it. Packages that depend on each other use a real
range (`^0.1.0`), not `*`.

1. Bump the `version` of each package that changed, and the ranges that point at it.
2. Push a tag named `packages-v<version>` (for example `packages-v0.1.1`). The `npm-publish` workflow runs lint and
   tests, then `node tools/npm-release.mjs --publish --provenance`: it packs every package, refuses a tarball without
   LICENSE or README, with code comments beyond JSDoc and licence headers, with an absolute path, or that fails the
   scrub, and publishes each version not on npm yet in dependency order, with npm provenance and no stored token.

From a maintainer's machine, in a fresh clone of github.com/hermoso-ai/hermoso:

```sh
npm install
node tools/npm-release.mjs                                   # gates only
node tools/npm-release.mjs --publish --userconfig <npmrc>    # gates, then publish what is not on npm yet
```

A re-run after a partial failure skips the versions that are already published.
