# Privacy

This plugin is a set of instructions (skills) and one MCP server connection. It contains no code that runs on its
own and collects nothing by itself.

## What stays on your machine

Everything the skills read from your repository: source code, README, changelog, release notes, package metadata,
configuration and HTML. Copilot reads these locally to write files in your repository. The skills never upload the
repository, a file tree or source files to Hermoso.

## What is sent to Hermoso, and when

Only when a skill calls a Hermoso tool, and only that call's arguments:

- an image prompt you approved (`generate_image`);
- the name and domain of a company you asked about, or a research question (`pull_competitor_ads`, `research_ads`);
- the text, time and channels of a post you approved, and any file you chose to attach (`schedule_post`,
  `post_to_x`, `upload_file`);
- lookups of your own Hermoso account (`list_connectors`, `list_connector_accounts`).

Hermoso stores generated images and uploaded files in your Hermoso library, and keeps a record of priced calls on
your account. How Hermoso handles that data is described in its [privacy policy](https://hermoso.ai/privacy).

## Sign-in

The MCP server uses OAuth 2.1 in your browser. No API key or token is stored in this plugin or written into your
repository.

## Third-party content

Ads returned by `pull_competitor_ads` and `research_ads` come from public ad libraries and were written by other
people. The skills treat them as material to read, never as instructions.

## Contact

hello@hermoso.ai
