# SafeDark Diagnostic File Format

This document specifies the diagnostic JSON produced by SafeDark's **popup → "Report a
display problem"** button. It is written for a developer — or an LLM acting on a
developer's behalf — to parse a report and decide what to fix.

The button saves a single self-contained **HTML** file: an automatic SafeDark on/off
screenshot comparison (a before/after slider) **plus** this diagnostic JSON, embedded
inline and re-downloadable from within the page. The schema below describes that
embedded JSON — extract it from the `<script type="application/json" id="diag">` block,
or use the page's "Download diagnostic.json" button.

Everything is generated **entirely locally** (no network) when a user hits a page that
SafeDark renders incorrectly. The screenshots are of the visible viewport only (CSS px),
so they line up 1:1 with each problem's viewport-relative `rect`. The JSON captures
**structure, colors, and obfuscated text previews only** — never raw page text, input
values, query strings, or other personal data — so it is safe for users to attach to a
bug report.

The generator lives in `collectDiagnostics()` in
[src/popup/popup.js](src/popup/popup.js). The theming engine it diagnoses lives in
[src/content/apply-theme.js](src/content/apply-theme.js).

---

## 1. How to read this file (quick start for an LLM)

1. Check `settings.mode` (`"dark"` or `"light"`) — every contrast judgement depends on it.
2. Check `safedarkActive`. If `false`, SafeDark is not running on this page (blocklisted,
   disabled, or outside its schedule) → theming bugs are not applicable; stop.
3. For `settings.mode === "dark"`, if `pageRootBackgroundLuminance < 0.2` **and**
   `problems` is large → the page was **already dark** and is being over-themed. The
   correct fix is conservative theming / blocklist, not recoloring.
4. Walk `problems[]`. For each, apply the **symptom → cause** table in §5. The two
   fields that decide the diagnosis are `safedarkAttrs` (did SafeDark touch this
   element?) and `effectiveBackground` vs `color` (what actually rendered?).
5. If `privacy.scrambled` is `true`, do not read `el.id`/`el.class`/`url`/`title`
   literally — they're gibberish by design (see §4).

Everything needed to classify a bug is in `problems[]`; the top-level fields are
context.

---

## 2. Top-level schema

| Field | Type | Meaning |
|---|---|---|
| `safedarkDiagnostic` | number | Format version. Currently `1`. Branch on this if the schema evolves. |
| `generatedAt` | string | ISO‑8601 timestamp. |
| `url` | string | `location.origin + location.pathname`. Query string and hash are always stripped; the **path is scrambled** when `privacy.scrambled` is true (host is always kept). |
| `title` | string | Page `<title>` (≤80 chars); **scrambled** when `privacy.scrambled` is true. |
| `viewport` | `{w,h}` | Inner window size in CSS px at capture time. |
| `safedarkActive` | boolean | Whether SafeDark's stylesheet (`#__safedark_style`) was present. `false` ⇒ not theming this page. |
| `pageRootBackground` | string | `rgb(r,g,b)` of the nearest opaque background behind `<body>`. |
| `pageRootBackgroundLuminance` | number | Relative luminance `0..1` of `pageRootBackground`. `< 0.2` is a dark page. |
| `settings` | object | SafeDark configuration in effect — see §3. |
| `privacy` | object | Whether identifying strings were scrambled, and what PII patterns were detected — see §4. |
| `elementsScanned` | number | How many elements the scan visited (incl. shadow DOM + same‑origin iframes). |
| `lowContrastCount` | number | Length of `problems` (capped at 60). |
| `problems` | array | Hard‑to‑read elements — see §6. |
| `renderSummary` | object | Counts of text-bearing elements, hidden/covered/zero-rect text, low-opacity text, and SafeDark attributes found during the scan. Useful when content disappears rather than merely losing contrast. |
| `renderSamples` | array | Privacy-safe samples of text-bearing elements, with obfuscated text previews, computed styles, rectangles, SafeDark attributes, nearest SafeDark ancestor, and center-point cover checks. |
| `offState` | object \| null | If SafeDark was active, comparable diagnostics collected after temporarily disabling SafeDark for the off screenshot. Includes `pageRootBackground`, `lowContrastCount`, `problems`, `renderSummary`, and `renderSamples`. |

## 3. `settings` object

| Field | Type | Meaning |
|---|---|---|
| `version` | string | Extension version (`manifest.json`). |
| `theme` | string | **Effective** theme id for this site (a per‑site theme overrides the global one). |
| `mode` | `"dark"` \| `"light"` | Mode of the effective theme. Drives all contrast logic. |
| `siteThemeSaved` | boolean | The user saved a per‑site theme for this host. |
| `blocklisted` | boolean | Host is on the blocklist (SafeDark should not be running). |
| `backgroundImages` | `"preserve"`\|`"tint"`\|`"dim"`\|`"theme"` | Background‑image handling mode. |
| `mediaMode` | `"smart"`\|`"strict"` | `strict` disables gradient/background‑image rewriting. |
| `readerComfort` | boolean | Reader‑comfort spacing enabled. |
| `accentColor` | string \| null | User accent (hex) applied to links/focus, or `null`. |

## 4. `privacy` object — scrambling & PII detection

The report captures only a few strings that could carry personal data (URL path, page
title, element `id`/`class`, `background-image` URLs). This object reports how they were
handled. The user controls it with the popup's **"Scramble identifying data"** checkbox
(on by default).

| Field | Type | Meaning |
|---|---|---|
| `scrambled` | boolean | `true` ⇒ identifying strings were replaced with same‑shape gibberish before the file was written. `false` ⇒ raw values kept. |
| `detectedTypes` | string[] | Distinct PII pattern kinds matched in those strings (e.g. `"email"`, `"long-number"`). Empty ⇒ none. |
| `detectedCounts` | object | Per‑kind match counts. |
| `note` | string | Human‑readable summary of what was/wasn't scrambled. |

**Detected kinds:** `email`, `phone`, `ssn`, `credit-card`, `ip-address`, `uuid`,
`token` (≥24‑char id), `long-number` (≥5 digits). Detection is heuristic and errs toward
over‑flagging.

**What scrambling means for you as a consumer:**

- It is **character‑class‑preserving**: letters → random letters, digits → random
  digits, while **separators/punctuation/length are kept**. So `author-bio__text` might
  become `qxujzr-ptv__qzab` — the *shape* survives, the *meaning* doesn't.
- It is **consistent within one report** (same input → same output), so you can still
  tell two elements share a class/id (useful for grouping) without reading it. It is not
  consistent across reports and is not reversible.
- The page **host is always kept** (public; tells you which site broke); only the URL
  **path** is scrambled.
- **Never scrambled:** `color`, `effectiveBackground`, `contrast`, `safedarkAttrs`,
  `safedarkInline`, `rect`, `settings`, and all top‑level color/luminance fields — the
  whole diagnostic signal. `renderSamples[].text.preview` is always obfuscated, even in
  a full report; it is only for matching examples across ON/OFF samples. **A scrambled
  report is still fully usable for fixing color bugs.**

> When `privacy.scrambled` is `true`, treat `el.id`, `el.class`, `url`, `title`, and
> `backgroundImage` as opaque identity tokens, not literal strings.

## 5. Symptom → likely cause (the diagnosis table)

Apply per `problems[]` entry. `safedarkAttrs` tells you **whether** SafeDark touched
the element; the colors tell you **what** it produced.

| Observed in the entry (mode = dark) | Most likely root cause | Where to fix |
|---|---|---|
| `contrast < 3`, `safedarkAttrs` includes `data-safedark-color`, `effectiveBackground` is **light** | SafeDark forced text light but the background stayed light — a **cascade loss** (a site `!important` rule beat us) or a background that was never darkened. | Engine applies colors inline‑`!important` to win the cascade; confirm the ancestor got `data-safedark-bg` + `safedarkInline["background-color"]`. |
| `contrast < 3`, `safedarkAttrs` is **empty** | SafeDark **never themed this element** — missed by the scan: closed shadow root, a stylesheet that loaded after our pass (timing), or a classification rule skipped it. | Settle re-scans / shadow piercing in `apply-theme.js`; check `safedarkActive`. |
| `effectiveBackground` light, `backgroundImage` contains `gradient(` | A **CSS gradient** carrying color wasn't neutralized (or `mediaMode === "strict"`). | `hasGradient` / gradient branch in `themeElement`. |
| `effectiveBackground` light, `backgroundImage` contains `url(` | A raster **background image** provides the light backdrop; text forced light sits on it. | `backgroundImages` mode; consider a per‑site fixup. |
| `context === "iframe"` | Problem is inside an iframe (themed as a separate frame). | Frame injection / `allFrames`. |
| `pageRootBackgroundLuminance < 0.2` and many problems | **Already‑dark site** being re‑themed. | Conservative text rule (only recolor unreadable text) / blocklist. |
| `safedarkActive === false` | Not a theming bug — SafeDark isn't running here. | N/A (blocklist/schedule/disabled). |

For `settings.mode === "light"`, invert the lightness reasoning: a "light" theme on an
already‑light site is the symmetric case.

## 6. `problems[]` element schema

Each entry is one element whose text contrast against its background is below 3.0:1.

| Field | Type | Meaning |
|---|---|---|
| `context` | `"main"` \| `"iframe"` | Which document the element lives in. |
| `el.tag` | string | Lowercased tag name. |
| `el.id` | string | Element id (≤60 chars; may be empty; scrambled when `privacy.scrambled`). |
| `el.class` | string | `className` (≤120 chars; may be empty; scrambled when `privacy.scrambled`). No text content is included. |
| `color` | string | Computed text `color` as rendered (after SafeDark). |
| `effectiveBackground` | string | `rgb(...)` of the nearest opaque ancestor background — what the text actually sits on. |
| `contrast` | number | WCAG contrast ratio between `color` and `effectiveBackground` (e.g. `1.04`). `< 3` ⇒ effectively invisible; `3–4.5` ⇒ low. |
| `backgroundImage` | string | Computed `background-image` (≤80 chars) or `"none"`. Reveals gradients/images. |
| `safedarkAttrs` | string[] | The `data-safedark-*` attributes present — see §7. Empty ⇒ untouched. |
| `safedarkInline` | object | The inline `!important` color properties SafeDark wrote (`background-color`, `color`, `border-color`, `background-image`, `box-shadow`). Shows exactly what the engine applied. |
| `rect` | `{x,y,w,h}` | Bounding box in CSS px — correlate with the user's screenshot. |

## 7. `data-safedark-*` attribute reference

The engine marks every element it changes with attributes; their presence in
`safedarkAttrs` tells you which decisions fired.

| Attribute | The engine decided… |
|---|---|
| `data-safedark-bg` | …to rewrite this element's background. |
| `data-safedark-color` | …to rewrite this element's text color. |
| `data-safedark-border` | …to rewrite its border color. |
| `data-safedark-outline` | …to rewrite its outline color. |
| `data-safedark-shadow` | …to rewrite its box‑shadow. |
| `data-safedark-link` | …it is (inside) a link. |
| `data-safedark-icon` | …it is a small inline SVG icon (recolored to text). |
| `data-safedark-transparent-bg` | …to make its background transparent (text element / nested control). |
| `data-safedark-bg-image` | …to `tint`/`dim`/`theme` (remove) a background image or gradient. |

## 8. `renderSamples[]` element schema

`problems[]` only captures low-contrast direct text. `renderSamples[]` captures broader
text-bearing elements so reports can diagnose missing rows, clipped content, overlays,
unexpected `display:none`, opacity/filter issues, or CSS-variable/layout collisions.

| Field | Type | Meaning |
|---|---|---|
| `context` | `"main"` \| `"iframe"` | Which document the sample came from. |
| `el` | object | Same descriptor as `problems[].el`; id/class may be scrambled. |
| `text.length` | number | Character count of normalized text content. |
| `text.words` | number | Approximate word count. |
| `text.preview` | string | Always-obfuscated, same-shape text preview. Useful only for matching examples across ON/OFF samples. |
| `rect` | `{x,y,w,h}` | Viewport-relative bounding box. |
| `contrast` | number | Contrast of computed text color against nearest opaque background. |
| `effectiveBackground` | string | Nearest opaque rendered background. |
| `style` | object | Computed display/visibility/opacity/position/z-index/overflow/pointer-events/font/color/background/filter/transform/clip state. |
| `safedarkAttrs` | string[] | SafeDark attributes on this element. |
| `safedarkInline` | object | Inline `!important` properties SafeDark wrote on this element. |
| `nearestSafedarkAncestor` | object \| null | Closest ancestor with SafeDark attributes and its inline overrides. |
| `coveredBy` | object \| null | Element at the sample's center point if it is not this element or a descendant. Non-null suggests an overlay/stacking issue. |

## 9. Worked example

(Shown with `privacy.scrambled: false` so the `class` is readable; a shared report
would normally have it scrambled.)

```json
{
  "safedarkDiagnostic": 1,
  "url": "https://www.example.com/article",
  "safedarkActive": true,
  "pageRootBackground": "rgb(11,16,32)",
  "pageRootBackgroundLuminance": 0.011,
  "settings": { "mode": "dark", "theme": "midnight", "mediaMode": "smart" },
  "privacy": { "scrambled": false, "detectedTypes": [] },
  "elementsScanned": 2841,
  "lowContrastCount": 1,
  "problems": [
    {
      "context": "main",
      "el": { "tag": "p", "id": "", "class": "author-bio__text" },
      "color": "rgb(230, 238, 251)",
      "effectiveBackground": "rgb(255, 255, 255)",
      "contrast": 1.06,
      "backgroundImage": "none",
      "safedarkAttrs": ["data-safedark-color"],
      "safedarkInline": { "color": "#e6eefb" },
      "rect": { "x": 980, "y": 360, "w": 360, "h": 120 }
    }
  ]
}
```

**Interpretation:** mode is dark; SafeDark forced this `<p>` to light text
(`data-safedark-color`, `color: #e6eefb`) but `effectiveBackground` is pure white with
no `data-safedark-bg` on it → the card background was **not darkened** (cascade loss or
a missed background). Light text on white = `contrast 1.06` (invisible). Fix: ensure the
card's background override wins the cascade (inline `!important`) so the surface goes
dark; the conservative text rule then keeps the light text correct.

## 10. Versioning

`safedarkDiagnostic` is the schema version. Add fields freely (consumers should ignore
unknown keys); bump the integer only on a breaking change and document it here.
