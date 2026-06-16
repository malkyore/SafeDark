// SafeDark — turns settings + theme into injected CSS.
//
// The content script decides which page elements need rewritten colors. This file
// supplies the stable rules those elements use plus palette helpers shared by the
// popup/background/content scripts.
(function () {
  const SafeDark = (globalThis.SafeDark ||= {});

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return { r: 0, g: 0, b: 0 };
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function rgbToHex(rgb) {
    const toHex = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
    return "#" + toHex(rgb.r) + toHex(rgb.g) + toHex(rgb.b);
  }

  function mix(a, b, amount) {
    return rgbToHex({
      r: a.r + (b.r - a.r) * amount,
      g: a.g + (b.g - a.g) * amount,
      b: a.b + (b.b - a.b) * amount,
    });
  }

  SafeDark.getThemePalette = function (settings) {
    const s = SafeDark.normalizeSettings(settings);
    const t = SafeDark.getTheme(s.theme, s);
    const out = {};

    for (const [key, value] of Object.entries(t.colors)) {
      out[key] = value;
    }
    if (s.accentColor) {
      out.link = s.accentColor;
    }

    return out;
  };

  // The full stylesheet injected into the page.
  SafeDark.buildStyleCss = function (settings) {
    const p = SafeDark.getThemePalette(settings);
    const mode = SafeDark.getThemeMode(settings);
    const shadowColor =
      mode === "light" ? "rgba(60, 45, 25, 0.18)" : "rgba(0, 0, 0, 0.55)";
    const selectionFg = mode === "light" ? p.background : p.text;
    const cssVars = [
      "--background",
      "--background-color",
      "--bg",
      "--body-bg",
      "--page-bg",
      "--surface",
      "--card-bg",
      "--panel-bg",
      "--color-bg",
      "--color-background",
      "--text",
      "--text-color",
      "--color-text",
      "--foreground",
      "--link-color",
      "--accent",
      "--accent-color",
      "--border",
      "--border-color",
    ];
    const cssVarRules = cssVars
      .map((name) => {
        let value = p.surface;
        if (/text|foreground/.test(name)) value = p.text;
        else if (/link|accent/.test(name)) value = p.link;
        else if (/border/.test(name)) value = p.border;
        else if (/body|page|background$|color-background/.test(name)) value = p.background;
        return `  ${name}: ${value} !important;`;
      })
      .join("\n");

    return [
      "/* SafeDark: force a theme palette without filtering media */",
      ":root {",
      `  color-scheme: ${mode} !important;`,
      `  --safedark-page-bg: ${p.background};`,
      `  --safedark-surface: ${p.surface};`,
      `  --safedark-elevated: ${p.elevated};`,
      `  --safedark-control: ${p.control};`,
      `  --safedark-text: ${p.text};`,
      `  --safedark-muted: ${p.muted};`,
      `  --safedark-link: ${p.link};`,
      `  --safedark-border: ${p.border};`,
      `  --safedark-shadow: ${shadowColor};`,
      cssVarRules,
      "}",
      "html, body {",
      "  background-color: var(--safedark-page-bg) !important;",
      "  color: var(--safedark-text) !important;",
      "}",
      "[data-safedark-bg] {",
      "  background-color: var(--safedark-bg-override) !important;",
      "}",
      "[data-safedark-color] {",
      "  color: var(--safedark-color-override) !important;",
      "}",
      "[data-safedark-border] {",
      "  border-color: var(--safedark-border-override) !important;",
      "}",
      "[data-safedark-outline] {",
      "  outline-color: var(--safedark-outline-override) !important;",
      "}",
      "[data-safedark-shadow] {",
      "  box-shadow: var(--safedark-shadow-override) !important;",
      "}",
      "a, a *, [data-safedark-link] {",
      "  color: var(--safedark-link) !important;",
      "}",
      "[data-safedark-icon] {",
      "  color: var(--safedark-color-override, var(--safedark-text)) !important;",
      "  fill: currentColor !important;",
      "  stroke: currentColor !important;",
      "}",
      "[data-safedark-icon] * {",
      "  fill: currentColor !important;",
      "  stroke: currentColor !important;",
      "}",
      "[data-safedark-bg-image='tint'] {",
      "  background-color: color-mix(in srgb, var(--safedark-control) 55%, transparent) !important;",
      "  background-blend-mode: multiply !important;",
      "}",
      "[data-safedark-bg-image='dim'] {",
      "  filter: brightness(0.82) saturate(0.88) !important;",
      "}",
      "[data-safedark-bg-image='theme'] {",
      "  background-image: none !important;",
      "}",
      "input:not([type='image']), textarea, select, button {",
      "  background-color: var(--safedark-control) !important;",
      "  color: var(--safedark-text) !important;",
      "  border-color: var(--safedark-border) !important;",
      "}",
      "[data-safedark-transparent-bg] {",
      "  background-color: transparent !important;",
      "  border-color: transparent !important;",
      "}",
      "::placeholder {",
      "  color: var(--safedark-muted) !important;",
      "}",
      "::selection {",
      "  background-color: var(--safedark-link) !important;",
      `  color: ${selectionFg} !important;`,
      "}",
      "[data-safedark-reader] article, [data-safedark-reader] main, [data-safedark-reader] p, [data-safedark-reader] li {",
      "  line-height: 1.65 !important;",
      "}",
      "[data-safedark-reader] pre, [data-safedark-reader] code {",
      "  background-color: var(--safedark-elevated) !important;",
      "  color: var(--safedark-text) !important;",
      "  border-color: var(--safedark-border) !important;",
      "}",
    ].join("\n");
  };
})();
