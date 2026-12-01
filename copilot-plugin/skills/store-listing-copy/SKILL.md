---
name: store-listing-copy
description: Write App Store and Google Play listing copy (name, subtitle, short and full description, keywords, promotional text, release notes) from the mobile app's own source code, into fastlane's metadata folders with every field checked against the store's character limit, plus a screenshot plan with capture commands. Use when the user asks for App Store or Play Store copy, ASO keywords, "what's new" text for a version, or store screenshots for an app in this repository. Free; the one optional paid step (a Play feature graphic background from Hermoso) is priced first and runs only after the user agrees.
---

# Store listing copy from the app's source

A store listing should describe what the app actually does. The source code is the most accurate description there
is: the screens, the navigation, the permissions and the strings the user sees. This skill reads those, writes the
listing into the files fastlane `deliver` and `supply` upload (whether or not the project uses fastlane yet, the
layout is a clear place to keep listing text under version control), and checks every field's length.

## 1. Read the app (free)

- **Identity**: iOS `Info.plist` (`CFBundleDisplayName`), the Xcode project's bundle id and marketing version;
  Android `app/build.gradle(.kts)` (`applicationId`, `versionName`, `versionCode`) and `res/values/strings.xml`
  (`app_name`); Expo `app.json` / `app.config.*`; Flutter `pubspec.yaml`.
- **Features**: the screen list from the navigation (SwiftUI `NavigationStack`/`TabView`, Android navigation graph
  or Compose `NavHost`, React Navigation or Expo Router routes, Flutter routes). For each main screen, the user-facing
  strings (`Localizable.strings` / `.xcstrings`, `strings.xml`, i18n JSON).
- **Permissions and integrations**: `NS*UsageDescription` keys, `AndroidManifest.xml` permissions, HealthKit,
  widgets, watch or wear targets, in-app purchase product ids, sign-in providers. These are features worth listing and
  facts the listing must not contradict.
- **What changed**: for release notes, `git log <previous tag>..HEAD` and merged PR titles, as in the
  `release-launch-posts` skill.
- **Existing listing**: `fastlane/metadata/` if it exists. Edit it rather than replacing it, and keep what is right.

Write down each feature with the file that proves it. A feature with no file behind it does not go in the listing.

## 2. Write the fields

**App Store** (`fastlane/metadata/<locale>/`, locale such as `en-US`):

| file | limit | notes |
| --- | --- | --- |
| `name.txt` | 30 | the app name, optionally with a short descriptor |
| `subtitle.txt` | 30 | the main benefit, not a repeat of the name |
| `promotional_text.txt` | 170 | can change without a new version |
| `description.txt` | 4000 | first 2 to 3 lines carry it; short paragraphs; features from step 1 |
| `keywords.txt` | 100 | comma separated, no spaces after commas, no words already in the name or subtitle |
| `release_notes.txt` | 4000 | user-facing changes only |

**Google Play** (`fastlane/metadata/android/<locale>/`, locale such as `en-US`):

| file | limit | notes |
| --- | --- | --- |
| `title.txt` | 30 | |
| `short_description.txt` | 80 | shown above the fold |
| `full_description.txt` | 4000 | Play indexes this text for search, so name the features plainly |
| `changelogs/<versionCode>.txt` | 500 | |

Rules for both: no prices, no "best" or "#1" claims, no other platforms' names, no competitor names, and nothing the
app does not do. Match the app's own tone from its strings.

## 3. Check every length

Count each file with a command, not by eye, and fix anything over its limit:

```bash
for f in fastlane/metadata/*/*.txt fastlane/metadata/android/*/*.txt; do printf '%5d  %s\n' "$(tr -d '\n' < "$f" | wc -m)" "$f"; done
```

Report a table of field, count and limit.

## 4. Screenshot plan (free)

List 5 to 8 screens in the order a new user should see them, each with a caption of 2 to 6 words and the screen's
file. Give the capture commands for the project's setup: `xcrun simctl io booted screenshot <file>.png` for iOS
simulators, `adb exec-out screencap -p > <file>.png` for Android, or the project's existing fastlane `snapshot` /
`screengrab` configuration if it has one. Captioned frames can be SVG files in the repo (caption text set by code
above the screenshot), rasterised with a tool already on the machine, as in the `social-preview-images` skill; do
not install anything without asking. Check the current required screenshot sizes in App Store Connect and the Play
Console before rendering, since they change.

## Paid steps: quote first

The only paid step is optional: a background picture for the Google Play feature graphic (1024x500) from Hermoso's
`generate_image`, with the app name and tagline set on top by code afterwards. Everything else in this skill costs
nothing.

1. Ask for the price: call `generate_image` with the arguments you intend to use plus `"get_cost": true`, for example
   `{"prompt": "<scene for the app's theme, no text, no logo>", "aspectRatio": "16:9", "useBrand": false, "get_cost": true}`.
   Nothing runs and nothing is charged; the answer is the price in credits.
2. Tell the user that price in credits and what it buys (one background picture), then wait for their yes. If they
   already told you in this conversation to go ahead with paid steps without asking, follow that preference and go on.
3. Run it with the same arguments, `"expected_credits": <the quoted number>` and an `"idempotency_key"` you choose
   once. If the live price differs, the call is refused unbilled: tell the user the new price and ask again. On a
   timeout or unclear error, retry with the SAME key, which never charges twice.
4. Download it with `curl -L -o fastlane/metadata/android/<locale>/images/featureGraphic-background.png "<url>"`,
   compose the 1024x500 `featureGraphic.png` from it with the text on top, and look at the result.

Hermoso tools come from the `hermoso` MCP server this plugin installs; the first call opens a browser sign-in. If a
tool named here is not in your tool list, call `find_tools` with its name, then `call_tool`, with the same
arguments. Do not bring credits up again after the result.
