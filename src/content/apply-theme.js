// SafeDark — content script. Injected at document_start ONLY on sites the extension
// intends to theme (the background registers it with the blocklist excluded), so it
// never runs on excepted sites.
//
// Order of operations to avoid a flash of white:
//   1. Immediately inject baseline theme palette rules.
//   2. Scan the DOM and rewrite page colors to theme colors. Media elements
//      are skipped, so photos/video/canvas are not inverted or dimmed.
//   3. Asynchronously read the real settings and refine to the chosen theme/options,
//      or remove the style if this page should not be themed right now.
//   4. React live to settings changes and DOM mutations.
(function () {
  // Guard against double execution (the content script may be both statically
  // registered and injected via scripting.executeScript when toggled on).
  if (window.__safedarkLoaded) return;
  window.__safedarkLoaded = true;

  const NS = globalThis.SafeDark;
  const STYLE_ID = "__safedark_style";
  const ATTRS = {
    bg: "data-safedark-bg",
    color: "data-safedark-color",
    border: "data-safedark-border",
    outline: "data-safedark-outline",
    link: "data-safedark-link",
    transparentBg: "data-safedark-transparent-bg",
    shadow: "data-safedark-shadow",
    icon: "data-safedark-icon",
    bgImage: "data-safedark-bg-image",
  };
  const VARS = [
    "--safedark-bg-override",
    "--safedark-color-override",
    "--safedark-border-override",
    "--safedark-outline-override",
    "--safedark-shadow-override",
  ];
  const MEDIA_SELECTOR = [
    "img",
    "picture",
    "video",
    "canvas",
    "iframe",
    "embed",
    "object",
    "math",
    'input[type="image"]',
  ].join(",");
  const CONTROL_SELECTOR = [
    "input:not([type='image'])",
    "textarea",
    "select",
    "button",
    "[role='button']",
  ].join(",");
  const TEXT_ENTRY_SELECTOR = [
    "input:not([type='hidden']):not([type='checkbox']):not([type='radio']):not([type='image']):not([type='button']):not([type='submit']):not([type='reset'])",
    "textarea",
    "[contenteditable='true']",
    "[role='combobox']",
    "[role='searchbox']",
    "[role='textbox']",
  ].join(",");
  const CONTROL_CLUSTER_SELECTOR = [
    "[role='search']",
    "[data-safedark-control-shell]",
  ].join(",");
  const TEXT_ENTRY_CONTAINER_SELECTOR = [
    CONTROL_CLUSTER_SELECTOR,
    "form",
    "label",
    "fieldset",
  ].join(",");
  const SURFACE_SELECTOR = [
    "article",
    "aside",
    "blockquote",
    "code",
    "dialog",
    "fieldset",
    "form",
    "header",
    "footer",
    "main",
    "nav",
    "pre",
    "section",
    "[class*='sidebar' i]",
    "[id*='sidebar' i]",
    "[class*='widget' i]",
    "[id*='widget' i]",
    "[class*='card' i]",
    "[id*='card' i]",
    "[class*='module' i]",
    "[id*='module' i]",
    "[class*='panel' i]",
    "[id*='panel' i]",
    "[class*='rail' i]",
    "[id*='rail' i]",
    "[class*='ad-' i]",
    "[class*='-ad' i]",
    "[id*='ad-' i]",
    "[id*='-ad' i]",
    "[class*='advert' i]",
    "[id*='advert' i]",
    "[class*='sponsor' i]",
    "[id*='sponsor' i]",
    "table",
    "td",
    "th",
  ].join(",");
  const TYPOGRAPHY_SELECTOR = [
    "a",
    "abbr",
    "b",
    "cite",
    "code",
    "em",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "i",
    "label",
    "li",
    "p",
    "small",
    "span",
    "strong",
  ].join(",");

  let observer = null;
  let scanQueued = false;
  let scanJob = null;
  let isApplying = false;
  let currentSettings = NS.DEFAULTS;
  let currentPalette = NS.getThemePalette(NS.DEFAULTS);
  let currentMode = NS.getThemeMode(NS.DEFAULTS);
  const currentHost = location.hostname;
  const themedElements = new Set();
  // Per-pass memo of the luminance an element's themed background ends up with, so
  // contrast-aware text decisions don't re-walk/recompute the same ancestors.
  let bgLumCache = new WeakMap();
  // The last CSS we applied, plus shadow-root bookkeeping (see ensureShadowStyle).
  let currentCss = "";
  const shadowRoots = new Set();
  const shadowObservers = [];
  let sharedSheet = null;

  function getStyleEl() {
    let el = document.getElementById(STYLE_ID);
    if (!el) {
      el = document.createElement("style");
      el.id = STYLE_ID;
      // documentElement exists at document_start even before <head>.
      (document.head || document.documentElement).appendChild(el);
    } else if (el.parentNode !== (document.head || document.documentElement)) {
      // Keep the style at the end of <head> so it wins the cascade.
      (document.head || document.documentElement).appendChild(el);
    }
    return el;
  }

  function supportsAdopted() {
    return typeof CSSStyleSheet !== "undefined" && "replaceSync" in CSSStyleSheet.prototype;
  }

  // One constructable stylesheet shared by every open shadow root. Updating its
  // text re-styles all of them at once; the --safedark-* custom properties set on
  // the document :root inherit across shadow boundaries, so only the rules need to
  // be adopted here, not the variable definitions.
  function getSharedSheet() {
    if (!sharedSheet && supportsAdopted()) {
      try {
        sharedSheet = new CSSStyleSheet();
      } catch (e) {
        sharedSheet = null;
      }
    }
    return sharedSheet;
  }

  function setSharedSheetCss(css) {
    const sheet = getSharedSheet();
    if (sheet) {
      try {
        sheet.replaceSync(css);
        return;
      } catch (e) {
        // fall through to <style> clones
      }
    }
    for (const root of shadowRoots) {
      try {
        const s = root.querySelector && root.querySelector("style[data-safedark]");
        if (s) s.textContent = css;
      } catch (e) {}
    }
  }

  function applyCss(css) {
    currentCss = css;
    getStyleEl().textContent = css;
    setSharedSheetCss(css);
  }

  function ensureShadowStyle(root) {
    if (!root) return;
    const sheet = getSharedSheet();
    try {
      if (sheet && Array.isArray(root.adoptedStyleSheets)) {
        if (!root.adoptedStyleSheets.includes(sheet)) {
          root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
        }
        return;
      }
    } catch (e) {}
    try {
      if (root.querySelector && !root.querySelector("style[data-safedark]")) {
        const s = document.createElement("style");
        s.setAttribute("data-safedark", "");
        s.textContent = currentCss;
        root.appendChild(s);
      }
    } catch (e) {}
  }

  function observeShadow(root) {
    if (!root || shadowRoots.has(root)) return;
    shadowRoots.add(root);
    ensureShadowStyle(root);
    try {
      const mo = new MutationObserver((mutations) => {
        if (isApplying) return;
        for (const m of mutations) {
          for (const node of m.addedNodes) {
            if (node.nodeType === 1) scanSoon(node);
          }
          if (m.type === "attributes" && m.target.nodeType === 1) scanSoon(m.target);
        }
      });
      mo.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["style", "class"],
      });
      shadowObservers.push(mo);
    } catch (e) {}
  }

  function parseColor(value) {
    if (!value || value === "transparent") return null;
    const normalized = value.trim().toLowerCase();
    if (normalized === "rgba(0, 0, 0, 0)") return null;

    let m = /^rgba?\(([^)]+)\)$/.exec(normalized);
    if (!m) return null;

    const raw = m[1].replace(/\s*\/\s*/, ",").split(/[,\s]+/).filter(Boolean);
    if (raw.length < 3) return null;

    function channel(v) {
      if (v.endsWith("%")) return (parseFloat(v) / 100) * 255;
      return parseFloat(v);
    }

    function alpha(v) {
      if (v == null) return 1;
      if (v.endsWith("%")) return parseFloat(v) / 100;
      return parseFloat(v);
    }

    const color = {
      r: channel(raw[0]),
      g: channel(raw[1]),
      b: channel(raw[2]),
      a: alpha(raw[3]),
    };

    if (
      !Number.isFinite(color.r) ||
      !Number.isFinite(color.g) ||
      !Number.isFinite(color.b) ||
      !Number.isFinite(color.a) ||
      color.a <= 0.03
    ) {
      return null;
    }
    return color;
  }

  function luminance(c) {
    function linear(v) {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b);
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return { r: 0, g: 0, b: 0 };
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function rgbToHex(c) {
    const h = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
    return "#" + h(c.r) + h(c.g) + h(c.b);
  }

  function rgbToHsl(c) {
    const r = c.r / 255;
    const g = c.g / 255;
    const b = c.b / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return { h, s, l };
  }

  function hslToRgb(hsl) {
    const { h, s, l } = hsl;
    if (s === 0) return { r: l * 255, g: l * 255, b: l * 255 };
    const hue = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return {
      r: hue(p, q, h + 1 / 3) * 255,
      g: hue(p, q, h) * 255,
      b: hue(p, q, h - 1 / 3) * 255,
    };
  }

  function chroma(c) {
    return Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
  }

  // A "vivid" color carries brand/semantic meaning (a colored button, a syntax
  // token, a status badge) rather than being a neutral gray/black/white. SafeDark
  // keeps these instead of flattening them into the theme's neutral surfaces.
  function isVivid(c) {
    return Boolean(c) && chroma(c) > 40;
  }

  function contrastRatio(l1, l2) {
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  // Keep a vivid background's hue but pull its lightness into the current mode's
  // range, so a bright brand color becomes a usable dark surface (or vice versa).
  function adaptBrandBg(c) {
    const hsl = rgbToHsl(c);
    if (currentMode === "dark") {
      hsl.l = clamp(hsl.l, 0.16, 0.42);
      hsl.s = Math.min(hsl.s, 0.85);
    } else {
      hsl.l = clamp(hsl.l, 0.6, 0.9);
    }
    return rgbToHex(hslToRgb(hsl));
  }

  // Keep a vivid text color's hue but shift its lightness until it has enough
  // contrast against the background it will actually sit on. This preserves syntax
  // highlighting and colored labels without leaving them unreadable.
  function ensureReadable(c, bgLum) {
    const hsl = rgbToHsl(c);
    let rgb = c;
    let guard = 0;
    const dir = currentMode === "dark" ? 1 : -1;
    while (contrastRatio(luminance(rgb), bgLum) < 4.5 && guard < 14) {
      hsl.l = clamp(hsl.l + dir * 0.05, 0, 1);
      rgb = hslToRgb(hsl);
      guard += 1;
    }
    return rgbToHex(rgb);
  }

  function hasGradient(cs) {
    const bi = cs.backgroundImage;
    return Boolean(bi) && bi !== "none" && /gradient\(/i.test(bi);
  }

  function isMedia(el) {
    return el.matches && (el.matches(MEDIA_SELECTOR) || el.closest("math"));
  }

  function elementSize(el) {
    const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    const width = rect && rect.width ? rect.width : Number(el.getAttribute("width")) || 0;
    const height = rect && rect.height ? rect.height : Number(el.getAttribute("height")) || 0;
    return { width, height };
  }

  function isSvgIcon(el) {
    if (!el.matches || !el.matches("svg")) return false;
    const label = [
      el.getAttribute("aria-label"),
      el.getAttribute("role"),
      el.getAttribute("class"),
      el.id,
    ]
      .join(" ")
      .toLowerCase();
    if (/logo|brand|illustration|avatar|photo|chart|graph|map/.test(label)) return false;

    const size = elementSize(el);
    if ((size.width && size.width > 96) || (size.height && size.height > 96)) return false;
    return true;
  }

  function backgroundImageMode(cs) {
    if (!cs.backgroundImage || cs.backgroundImage === "none") return "";
    if (!/url\(/i.test(cs.backgroundImage)) return "";
    if (currentSettings.mediaMode === "strict") return "preserve";
    return currentSettings.backgroundImages || "preserve";
  }

  // The concrete CSS property each override controls. We write these inline with
  // `!important` (not via a stylesheet rule) because inline important declarations
  // win the author cascade no matter how specific a site's own `!important` rule is
  // — the only reliable way to force a theme onto stubborn widgets/cards.
  const VAR_PROPS = {
    "--safedark-bg-override": "background-color",
    "--safedark-color-override": "color",
    "--safedark-border-override": "border-color",
    "--safedark-outline-override": "outline-color",
    "--safedark-shadow-override": "box-shadow",
  };

  // Remember an element's own inline value for any property we overwrite, so
  // disabling SafeDark (or switching themes) restores the page exactly.
  const originalInline = new WeakMap();

  function setInlineImportant(el, prop, value) {
    let saved = originalInline.get(el);
    if (!saved) {
      saved = {};
      originalInline.set(el, saved);
    }
    if (!(prop in saved)) {
      saved[prop] = {
        value: el.style.getPropertyValue(prop),
        priority: el.style.getPropertyPriority(prop),
      };
    }
    if (el.style.getPropertyValue(prop) !== value || el.style.getPropertyPriority(prop) !== "important") {
      el.style.setProperty(prop, value, "important");
    }
  }

  function restoreInline(el) {
    const saved = originalInline.get(el);
    if (!saved) return;
    for (const prop in saved) {
      const o = saved[prop];
      if (o.value) el.style.setProperty(prop, o.value, o.priority);
      else el.style.removeProperty(prop);
    }
    originalInline.delete(el);
  }

  function setOverride(el, attr, varName, value) {
    if (!el.hasAttribute(attr)) el.setAttribute(attr, "");
    if (varName) {
      if (el.style.getPropertyValue(varName) !== value) {
        el.style.setProperty(varName, value);
      }
      const prop = VAR_PROPS[varName];
      if (prop && value) setInlineImportant(el, prop, value);
    }
    themedElements.add(el);
  }

  function setTransparentBackground(el) {
    if (!el.hasAttribute(ATTRS.transparentBg)) el.setAttribute(ATTRS.transparentBg, "");
    setInlineImportant(el, "background-color", "transparent");
    setInlineImportant(el, "border-color", "transparent");
    themedElements.add(el);
  }

  function clearElement(el) {
    for (const attr of Object.values(ATTRS)) el.removeAttribute(attr);
    for (const name of VARS) el.style.removeProperty(name);
    restoreInline(el);
  }

  function clearThemedElements() {
    for (const el of themedElements) {
      try {
        if (el && el.nodeType === 1) clearElement(el);
      } catch (e) {
        // keep clearing the rest
      }
    }
    themedElements.clear();
  }

  function backgroundFor(el, color) {
    if (el === document.documentElement || el === document.body) {
      return currentPalette.background;
    }
    if (isControlShell(el)) return currentPalette.control;
    if (el.matches(CONTROL_SELECTOR)) return currentPalette.control;
    if (isSurfaceShell(el)) return currentPalette.surface;

    const l = luminance(color);
    if (currentMode === "light") {
      if (l > 0.88) return currentPalette.background;
      if (l > 0.58) return currentPalette.surface;
      if (l > 0.22) return currentPalette.elevated;
      if (l > 0.08) return currentPalette.surface;
      return currentPalette.background;
    }

    if (l > 0.88) return currentPalette.background;
    if (l > 0.58) return currentPalette.surface;
    return currentPalette.elevated;
  }

  function shouldRewriteBackground(color) {
    if (!color) return false;
    const l = luminance(color);
    return currentMode === "light" ? true : l > 0.22;
  }

  // Luminance of the actual background behind `el`, used to choose a readable text
  // color. Because ancestors are themed before their children and our overrides are
  // applied inline-!important, an ancestor's *computed* background already reflects
  // the real rendered result — whether our override won or a stubborn site rule did.
  // Trusting it means text stays readable even when a background couldn't be themed.
  function effectiveBgLum(el) {
    let node = el;
    let depth = 0;
    while (node && node.nodeType === 1 && depth < 14) {
      if (bgLumCache.has(node)) return bgLumCache.get(node);
      let cs;
      try {
        cs = getComputedStyle(node);
      } catch (e) {
        break;
      }
      const bg = parseColor(cs.backgroundColor);
      if (bg) {
        const lum = luminance(bg);
        bgLumCache.set(node, lum);
        return lum;
      }
      if (node === document.body || node === document.documentElement) break;
      node = node.parentElement;
      depth += 1;
    }
    return luminance(hexToRgb(currentPalette.background));
  }

  function isTextEntry(el) {
    return el.matches && el.matches(TEXT_ENTRY_SELECTOR);
  }

  function containsTextEntry(el) {
    return el.querySelector && Boolean(el.querySelector(TEXT_ENTRY_SELECTOR));
  }

  function hasOwnReadableText(el) {
    const text = el.textContent || "";
    return text.trim().length > 0;
  }

  function pixelValue(value) {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : 0;
  }

  function totalPadding(cs) {
    return (
      pixelValue(cs.paddingTop) +
      pixelValue(cs.paddingRight) +
      pixelValue(cs.paddingBottom) +
      pixelValue(cs.paddingLeft)
    );
  }

  function hasVisibleBackgroundImage(cs) {
    return cs.backgroundImage && cs.backgroundImage !== "none";
  }

  function isMostlyTextElement(el) {
    if (!el.matches || !el.matches(TYPOGRAPHY_SELECTOR)) return false;
    if (el.children.length > 2) return false;
    return hasOwnReadableText(el);
  }

  function isSurfaceShell(el, cs) {
    if (!el.matches) return false;
    if (el.matches(SURFACE_SELECTOR)) return true;

    if (!cs) {
      try {
        cs = getComputedStyle(el);
      } catch (e) {
        return false;
      }
    }

    if (hasVisibleBorder(cs) || hasVisibleShadow(cs) || hasVisibleBackgroundImage(cs)) return true;
    if (totalPadding(cs) < 16) return false;
    if (!["block", "flex", "grid", "flow-root", "table", "table-cell"].includes(cs.display)) return false;
    if (!el.children.length) return false;

    const size = elementSize(el);
    return (!size.width || size.width > 120) && (!size.height || size.height > 60);
  }

  function isIconOnlyInteractive(el) {
    if (!el.matches || !el.matches("button, [role='button']")) return false;
    return !hasOwnReadableText(el);
  }

  function closestTextEntryCluster(el) {
    let node = el.parentElement;
    let depth = 0;
    while (node && node !== document.body && depth < 6) {
      if (node.matches(TEXT_ENTRY_CONTAINER_SELECTOR) && containsTextEntry(node)) return node;
      if (isControlShell(node)) return node;
      node = node.parentElement;
      depth += 1;
    }
    return null;
  }

  function radiusValue(value) {
    return Math.max(...String(value || "0").split(/\s+/).map((v) => parseFloat(v) || 0));
  }

  function looksLikeControlShell(cs) {
    return (
      hasVisibleBorder(cs) ||
      (cs.boxShadow && cs.boxShadow !== "none") ||
      radiusValue(cs.borderTopLeftRadius) > 8 ||
      radiusValue(cs.borderTopRightRadius) > 8 ||
      radiusValue(cs.borderBottomRightRadius) > 8 ||
      radiusValue(cs.borderBottomLeftRadius) > 8
    );
  }

  function isControlShell(el, cs) {
    if (isTextEntry(el)) return true;
    if (!containsTextEntry(el)) return false;
    if (el.matches(CONTROL_CLUSTER_SELECTOR)) return true;

    if (!cs) {
      try {
        cs = getComputedStyle(el);
      } catch (e) {
        return false;
      }
    }
    return looksLikeControlShell(cs);
  }

  function isNestedControlDecoration(el) {
    if (isTextEntry(el) || isControlShell(el)) return false;
    const cluster = closestTextEntryCluster(el);
    if (!cluster) return false;
    if (el.matches("button, [role='button']") && !isIconOnlyInteractive(el)) return false;
    return true;
  }

  function hasControlShellAncestor(el) {
    let node = el.parentElement;
    let depth = 0;
    while (node && node !== document.body && depth < 6) {
      if (isControlShell(node)) return true;
      node = node.parentElement;
      depth += 1;
    }
    return false;
  }

  function hasVisibleBorder(cs) {
    const widths = [
      cs.borderTopWidth,
      cs.borderRightWidth,
      cs.borderBottomWidth,
      cs.borderLeftWidth,
    ];
    const styles = [
      cs.borderTopStyle,
      cs.borderRightStyle,
      cs.borderBottomStyle,
      cs.borderLeftStyle,
    ];
    return widths.some((w, i) => parseFloat(w) > 0 && styles[i] !== "none");
  }

  function hasVisibleShadow(cs) {
    return cs.boxShadow && cs.boxShadow !== "none";
  }

  function shadowFor(cs) {
    const heavy = /rgba?\([^)]*,\s*(0\.[4-9]|1)\)/.test(cs.boxShadow);
    return heavy
      ? "0 12px 34px var(--safedark-shadow)"
      : "0 8px 22px var(--safedark-shadow)";
  }

  function setBackgroundImageMode(el, mode) {
    if (!mode || mode === "preserve") return;
    el.setAttribute(ATTRS.bgImage, mode);
    themedElements.add(el);
  }

  function applyTextColor(el, cs) {
    const fg = parseColor(cs.color);
    if (!fg) return;

    if (el.matches && el.matches("a, a *")) {
      setOverride(el, ATTRS.color, "--safedark-color-override", currentPalette.link);
      return;
    }

    const bgLum = effectiveBgLum(el);
    // Only recolor text that is NOT already readable on its themed background.
    // Leaving already-readable text untouched is what keeps sites that are
    // *already dark* working: their light-on-dark text stays as the site made
    // it, instead of being flipped into the background color (invisible).
    if (contrastRatio(luminance(fg), bgLum) >= 4.5) return;

    if (isVivid(fg)) {
      // Preserve a semantic hue (syntax token, colored label); only shift its
      // lightness far enough to become readable.
      setOverride(el, ATTRS.color, "--safedark-color-override", ensureReadable(fg, bgLum));
      return;
    }

    // Neutral text: pick whichever palette ink contrasts best with the bg.
    const useText =
      contrastRatio(luminance(hexToRgb(currentPalette.text)), bgLum) >=
      contrastRatio(luminance(hexToRgb(currentPalette.background)), bgLum)
        ? currentPalette.text
        : currentPalette.background;
    setOverride(el, ATTRS.color, "--safedark-color-override", useText);
  }

  function auditTextColors(candidates) {
    bgLumCache = new WeakMap();
    isApplying = true;
    try {
      for (const el of candidates) {
        if (!el || el.nodeType !== 1 || isMedia(el) || (el.matches && el.matches("svg"))) continue;
        let cs;
        try {
          cs = getComputedStyle(el);
        } catch (e) {
          continue;
        }
        applyTextColor(el, cs);
      }
    } finally {
      isApplying = false;
    }
  }

  function sanitizeFixupCss(css) {
    return String(css || "")
      .replace(/@import[^;]+;?/gi, "")
      .replace(/url\s*\([^)]*\)/gi, "none")
      .slice(0, 20000);
  }

  function themeElement(el) {
    if (!el || el.nodeType !== 1 || isMedia(el)) return;
    if (el.matches && el.matches("svg")) {
      if (isSvgIcon(el)) {
        setOverride(el, ATTRS.icon, "--safedark-color-override", currentPalette.text);
      }
      return;
    }

    let cs;
    try {
      cs = getComputedStyle(el);
    } catch (e) {
      return;
    }

    if (el.matches && el.matches("a, a *")) {
      setOverride(el, ATTRS.link, null, "");
    }

    const nestedTextEntry = isTextEntry(el) && hasControlShellAncestor(el);
    if (nestedTextEntry) {
      setTransparentBackground(el);
    }

    const bg = parseColor(cs.backgroundColor);
    const gradient = hasGradient(cs);
    const bgMode = backgroundImageMode(cs);
    setBackgroundImageMode(el, bgMode);

    if (
      gradient &&
      currentSettings.mediaMode !== "strict" &&
      !nestedTextEntry &&
      !isNestedControlDecoration(el)
    ) {
      // A decorative CSS gradient carries color we don't otherwise rewrite; drop it
      // and lay down a theme surface so forced text stays readable on top.
      setOverride(el, ATTRS.bg, "--safedark-bg-override", backgroundFor(el, bg || { r: 255, g: 255, b: 255 }));
      setBackgroundImageMode(el, "theme");
      setInlineImportant(el, "background-image", "none");
    } else if (shouldRewriteBackground(bg)) {
      if (nestedTextEntry || isNestedControlDecoration(el)) {
        setTransparentBackground(el);
      } else if (isVivid(bg)) {
        // Keep brand/semantic backgrounds (colored buttons, badges, alerts).
        setOverride(el, ATTRS.bg, "--safedark-bg-override", adaptBrandBg(bg));
      } else if (isMostlyTextElement(el) && !isSurfaceShell(el, cs)) {
        setTransparentBackground(el);
      } else {
        setOverride(el, ATTRS.bg, "--safedark-bg-override", backgroundFor(el, bg));
      }
    }

    applyTextColor(el, cs);

    if (hasVisibleBorder(cs) && !el.hasAttribute(ATTRS.transparentBg)) {
      setOverride(el, ATTRS.border, "--safedark-border-override", currentPalette.border);
    }

    if (hasVisibleShadow(cs)) {
      setOverride(el, ATTRS.shadow, "--safedark-shadow-override", shadowFor(cs));
    }

    const outline = parseColor(cs.outlineColor);
    if (outline && parseFloat(cs.outlineWidth) > 0 && cs.outlineStyle !== "none") {
      setOverride(el, ATTRS.outline, "--safedark-outline-override", currentPalette.link);
    }
  }

  // Collect elements to theme in document order, descending into open shadow roots
  // (which querySelectorAll cannot reach). Closed shadow roots are inaccessible and
  // are skipped. Returns parents before children so contrast-aware text decisions
  // can read already-themed ancestor backgrounds.
  function gatherCandidates(start) {
    const out = [];
    const stack = [start];
    while (stack.length && out.length < 30000) {
      const node = stack.pop();
      if (!node || node.nodeType !== 1) continue;
      out.push(node);
      const sr = node.shadowRoot;
      if (sr) {
        observeShadow(sr);
        const sk = sr.children;
        for (let i = sk.length - 1; i >= 0; i--) stack.push(sk[i]);
      }
      const ck = node.children;
      for (let i = ck.length - 1; i >= 0; i--) stack.push(ck[i]);
    }
    return out;
  }

  function themeTree(root) {
    if (!root) return;
    const start = root.nodeType === 1 ? root : document.documentElement;
    if (!start) return;

    const candidates = gatherCandidates(start);
    if (scanJob) {
      scanJob.candidates = scanJob.candidates.concat(candidates).slice(0, 30000);
    } else {
      scanJob = { candidates, index: 0 };
    }
    processScanJob();
  }

  function processScanJob() {
    if (!scanJob) return;
    const started = performance.now ? performance.now() : Date.now();

    isApplying = true;
    try {
      while (scanJob && scanJob.index < scanJob.candidates.length) {
        const el = scanJob.candidates[scanJob.index];
        scanJob.index += 1;
        try {
          themeElement(el);
        } catch (e) {
          // Never let one element abort the whole pass — keep theming the rest.
        }
        const now = performance.now ? performance.now() : Date.now();
        if (now - started > 14) break;
      }
    } finally {
      isApplying = false;
    }

    if (!scanJob) return;
    if (scanJob.index < scanJob.candidates.length) {
      requestAnimationFrame(processScanJob);
    } else {
      const candidates = scanJob.candidates;
      scanJob = null;
      auditTextColors(candidates);
    }
  }

  function scanSoon(root) {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => {
      scanQueued = false;
      getStyleEl();
      themeTree(root || document.documentElement);
    });
  }

  // Re-theme the whole tree. Idempotent on already-correct elements (setProperty
  // skips unchanged values), but crucially picks up elements whose *real* styles
  // applied only after our first pass — e.g. a sidebar card whose `background:#fff`
  // came from a stylesheet that hadn't loaded yet at document_start. Without this,
  // such elements stay un-themed because a stylesheet load is not a DOM mutation.
  let rescanTimer = null;
  function rescanAll() {
    if (!document.getElementById(STYLE_ID)) return; // theming not active right now
    themeTree(document.documentElement);
  }

  function scheduleRescan(delay) {
    if (rescanTimer) return;
    rescanTimer = setTimeout(() => {
      rescanTimer = null;
      rescanAll();
    }, delay || 200);
  }

  // The page's stylesheets are usually not applied at document_start, and may keep
  // arriving (web fonts, async/route-loaded CSS). Re-scan as the page settles.
  function scheduleSettleScans() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", rescanAll, { once: true });
    }
    window.addEventListener(
      "load",
      () => {
        rescanAll();
        setTimeout(rescanAll, 300);
        setTimeout(rescanAll, 1200);
      },
      { once: true }
    );
  }

  function retheme(settings) {
    currentSettings = NS.normalizeSettings(settings);
    currentPalette = NS.getThemePalette(currentSettings);
    currentMode = NS.getThemeMode(currentSettings);
    bgLumCache = new WeakMap();
    scanJob = null;
    isApplying = true;
    try {
      clearThemedElements();
      document.documentElement.toggleAttribute("data-safedark-reader", currentSettings.readerComfort);
      const fixup = NS.getSiteFixupCss ? sanitizeFixupCss(NS.getSiteFixupCss(currentSettings, currentHost)) : "";
      applyCss(NS.buildStyleCss(currentSettings) + (fixup ? "\n/* SafeDark local site fixup */\n" + fixup : ""));
    } finally {
      isApplying = false;
    }
    themeTree(document.documentElement);
  }

  function removeStyle() {
    stopObserver();
    for (const mo of shadowObservers) {
      try {
        mo.disconnect();
      } catch (e) {}
    }
    shadowObservers.length = 0;
    for (const root of shadowRoots) {
      try {
        if (sharedSheet && Array.isArray(root.adoptedStyleSheets)) {
          root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sharedSheet);
        }
        const s = root.querySelector && root.querySelector("style[data-safedark]");
        if (s) s.remove();
      } catch (e) {}
    }
    shadowRoots.clear();
    scanJob = null;
    clearThemedElements();
    const el = document.getElementById(STYLE_ID);
    if (el) el.remove();
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver((mutations) => {
      if (isApplying) return;
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          scanSoon(node);
          // A newly added stylesheet restyles existing elements without mutating
          // them, so a node-scoped scan misses it — trigger a full settle re-scan
          // (covers SPA route CSS and late/async stylesheets).
          if (node.matches && node.matches('link[rel~="stylesheet"], style')) {
            if (node.tagName === "LINK") {
              node.addEventListener("load", () => scheduleRescan(50), { once: true });
            }
            scheduleRescan(250);
          }
        }
        if (m.type === "attributes" && m.target.nodeType === 1) {
          scanSoon(m.target);
        }
      }
    });
    const begin = () => {
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["style", "class"],
      });
    };
    if (document.documentElement) begin();
    else document.addEventListener("DOMContentLoaded", begin, { once: true });
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  // --- 1) Instant baseline (no white flash) ----------------------------------
  retheme(NS.DEFAULTS);
  startObserver();
  scheduleSettleScans();

  // --- 2 & 3) Refine + live updates ------------------------------------------
  async function refresh() {
    let settings;
    try {
      settings = await NS.getSettings();
    } catch (e) {
      return; // extension context gone (e.g. reloaded) — leave baseline as-is
    }
    const active = NS.shouldDarken(settings, location.hostname, new Date());
    if (active) {
      try {
        retheme(NS.getEffectiveSettings(settings, location.hostname));
      } catch (e) {
        // A failed re-theme must not leave settings changes stuck until reload.
      }
      startObserver();
    } else {
      removeStyle();
    }
  }

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    // `settings` covers theme/options/master/blocklist changes; `_tick` is the
    // background's poke at schedule boundaries.
    if (changes.settings || changes._tick) refresh();
  });

  // The popup's "Report a display problem" briefly removes theming so it can grab a
  // before/after screenshot pair, then restores it. Done in-page (no settings write)
  // so it only affects this tab and self-heals on the next refresh if anything fails.
  browser.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "safedark:capture-revert") {
      removeStyle();
      // Resolve after two frames so the un-themed page has actually painted.
      return new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve({ ok: true })))
      );
    }
    if (msg.type === "safedark:capture-restore") {
      return refresh().then(() => ({ ok: true }), () => ({ ok: false }));
    }
  });

  refresh();
})();
