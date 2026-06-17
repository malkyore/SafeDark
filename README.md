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

## What the color engine handles

- **Contrast-aware text.** Text color is chosen against the background it will
  actually sit on, so transparent elements over a preserved light surface don't get
  forced to invisible light-on-light.
- **Semantic color preservation.** Vivid colors (colored buttons, status badges,
  alerts, diff add/del, syntax-highlight tokens) keep their hue and are only nudged
  in lightness to stay readable — instead of being flattened to one neutral color.
- **CSS gradients.** Decorative `linear`/`radial`/`conic` gradients (which carry color
  but no `background-color`) are neutralized to a theme surface so text on top stays
  readable.
- **Open shadow DOM.** The scan descends into open shadow roots and injects the
  theme's rules there (via `adoptedStyleSheets`), so web-component-based sites get
  themed too.

## Known limitations

- Sites that are *already* dark are largely left alone: their dark backgrounds are
  kept and their already-readable text is never recolored. Theming still adjusts
  links/borders/controls, so use the blocklist ("Disable here") if you want such a
  site fully untouched.
- **Closed** shadow roots are inaccessible to extensions and are not themed.
- `::before` / `::after` pseudo-element backgrounds can't be rewritten per-element;
  use a per-site CSS fixup if a decorative pseudo needs adjusting.
- `srcdoc` iframes (`about:srcdoc`) may not be matched by the content script.
- Inline `<svg>` that isn't classified as a small icon is treated as media and
  skipped, so some illustrations keep their original color.
- The engine reads computed styles from the live page, but it does not fetch remote
  stylesheets or make network requests.

## Reporting a broken page

The popup's **"Report a display problem"** (under *Theme files & site CSS*) scans the
current page for hard-to-read (low-contrast) elements and saves a single **local** HTML
file — an automatic SafeDark on/off screenshot comparison plus the diagnostic data
embedded inline. No manual screenshots, no network request, and no page text or personal
data is captured. Testers double-click the file to review it, then attach it to a bug
report. The embedded data format (and how to interpret it) is documented in
[DIAGNOSTIC_FORMAT.md](DIAGNOSTIC_FORMAT.md).

## Testing

`test/torture.html` packs every theming failure class onto one page, each section
labelled with the correct ("PASS =") result. Serve it over http and load with the
extension on:

```sh
cd test && python3 -m http.server 8000
# visit http://localhost:8000/torture.html, toggle with Alt+Shift+D to compare
```
