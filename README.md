# SafeDark

A Firefox extension that forces comfortable **dark and light themes on every
website** — built to be *demonstrably safer* than typical site-theming add-ons.

## Why "safe"?

- **No network access.** SafeDark makes zero outgoing requests. It has no analytics,
  no telemetry, and never phones home. You can confirm this in the Network panel.
- **No remote code.** Every line of code ships inside the package. Nothing is fetched
  or `eval`'d at runtime.
- **Minimal permissions.** Only `storage` (save your settings), `alarms` (the
  schedule), and `scripting` (inject the theme stylesheet/content script). The one
  broad permission, `host_permissions: <all_urls>`, is used *solely* to apply local
  theme styling — it never sends anything anywhere.
- **Local-only.** All settings live in `browser.storage.local` on your device.

## How it works

SafeDark uses a local **color-rewrite pass** rather than a page-wide brightness or
inversion filter:

1. A theme palette is injected at `document_start` to prevent an unstyled first
   paint.
2. The content script scans computed element colors and rewrites backgrounds, text,
   links, borders, and controls to the selected theme palette.
3. Real media — images, video, canvas, plugins, and iframes — is skipped, so photos
   and videos are not inverted or dimmed.
4. Themes are different palette definitions (see `src/common/themes.js`); your
   optional accent color can override the theme's link/focus color.

The content script is only registered on sites that should be themed (the blocklist
is excluded), and it injects a baseline style at `document_start`, so excepted sites
are never touched at all.

## Features

- Force site themes on all sites, with a **per-site blocklist** (exceptions).
- **Dark themes:** Dark, Darker, OLED Black, Graphite, Midnight Blue, Cool Blue, Nord,
  Forest, Deep Teal, Aubergine, Dark Rose, Ember, Dark Sepia, Coffee, Grayscale, High
  Contrast.
- **Light themes:** Parchment, Soft Beige, Linen, Warm Sand, Clean Paper, Mint Paper,
  Sky Wash, Rose Paper, Buttercream, Light Gray, Light Contrast.
- **Per-site themes:** changing the popup theme on a website saves that theme for
  that site; sites without a saved theme use the default theme.
- **Favorites and swatches:** favorite themes show up first, and popup swatches preview
  each palette.
- **Custom themes:** import/export local JSON theme files. See `THEME_AUTHORING.md`.
- **Accent color:** optionally apply one accent across links, focus rings, and
  selections.
- **Engine controls:** preserve/tint/dim/replace background images, strict media
  preservation, reader comfort, shadow rewriting, SVG icon recoloring, and local
  per-site CSS fixups.
- **Per-site toggle** ("Disable here" / "Enable here") from the popup.
- **Schedule:** turn SafeDark on/off automatically by time of day (overnight windows
  supported).
- **Keyboard shortcut:** `Alt+Shift+D` to toggle on/off.

## Project layout

```
manifest.json
src/common/logic.js       # shared decision logic (single source of truth)
src/common/themes.js      # theme palette table
src/common/build-css.js   # settings -> injected CSS
src/common/settings.js    # local storage helpers
src/background/background.js  # registration, schedule, hotkey, live injection
src/content/apply-theme.js   # the page-theming content script
src/popup/                # toolbar popup UI
src/options/              # schedule + blocklist management
icons/icon.svg
```

## Install (temporary, for development)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `manifest.json`.

Or with [`web-ext`](https://extensionworkshop.com/documentation/develop/getting-started-with-web-ext/):

```sh
web-ext run      # launches Firefox with the extension loaded
web-ext lint     # checks for AMO / Manifest issues
```

## Known limitations (v1)

- Sites that are *already* dark may still be restyled — add them to the blocklist
  ("Disable here").
- Inline `<svg>` icons are treated as media and skipped, so some icons may keep their
  original light-site color.
- The engine reads computed styles from the live page, but it does not fetch remote
  stylesheets or make network requests.
