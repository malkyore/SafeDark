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
  const BRAND_SELECTOR = [
    "[class*='logo' i]",
    "[id*='logo' i]",
    "[aria-label*='logo' i]",
    "[class*='brand' i]",
    "[id*='brand' i]",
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

  function applyCss(css) {
    getStyleEl().textContent = css;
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

  function isMedia(el) {
    return el.matches && (el.matches(MEDIA_SELECTOR) || el.closest("math"));
  }

  function isBrandCritical(el) {
    if (!el.matches || isTextEntry(el)) return false;
    if (!el.matches("svg, img, picture, [style*='background' i]")) return false;
    if (el.matches(BRAND_SELECTOR)) return true;
    const parentLink = el.closest("a, [role='link']");
    return Boolean(parentLink && parentLink.matches(BRAND_SELECTOR));
  }

  function elementSize(el) {
    const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    const width = rect && rect.width ? rect.width : Number(el.getAttribute("width")) || 0;
    const height = rect && rect.height ? rect.height : Number(el.getAttribute("height")) || 0;
    return { width, height };
  }

  function isSvgIcon(el) {
    if (!el.matches || !el.matches("svg")) return false;
    if (isBrandCritical(el)) return false;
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

  function setOverride(el, attr, varName, value) {
    if (!el.hasAttribute(attr)) el.setAttribute(attr, "");
    if (varName && el.style.getPropertyValue(varName) !== value) {
      el.style.setProperty(varName, value);
    }
    themedElements.add(el);
  }

  function setTransparentBackground(el) {
    if (!el.hasAttribute(ATTRS.transparentBg)) el.setAttribute(ATTRS.transparentBg, "");
    themedElements.add(el);
  }

  function clearElement(el) {
    for (const attr of Object.values(ATTRS)) el.removeAttribute(attr);
    for (const name of VARS) el.style.removeProperty(name);
  }

  function clearThemedElements() {
    for (const el of themedElements) {
      if (el && el.nodeType === 1) clearElement(el);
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
    if (isBrandCritical(el)) return;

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
    const bgMode = backgroundImageMode(cs);
    setBackgroundImageMode(el, bgMode);

    if (shouldRewriteBackground(bg)) {
      if (nestedTextEntry || isNestedControlDecoration(el)) {
        setTransparentBackground(el);
      } else if (isMostlyTextElement(el) && !isSurfaceShell(el, cs)) {
        setTransparentBackground(el);
      } else {
        setOverride(el, ATTRS.bg, "--safedark-bg-override", backgroundFor(el, bg));
      }
    }

    const fg = parseColor(cs.color);
    if (fg) {
      const color = el.matches && el.matches("a, a *") ? currentPalette.link : currentPalette.text;
      setOverride(el, ATTRS.color, "--safedark-color-override", color);
    }

    if (hasVisibleBorder(cs)) {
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

  function themeTree(root) {
    if (!root) return;
    const start = root.nodeType === 1 ? root : document.documentElement;
    if (!start || !start.querySelectorAll) return;

    const candidates = [start, ...start.querySelectorAll("*")].slice(0, 20000);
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
        themeElement(el);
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
      scanJob = null;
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

  function retheme(settings) {
    currentSettings = NS.normalizeSettings(settings);
    currentPalette = NS.getThemePalette(currentSettings);
    currentMode = NS.getThemeMode(currentSettings);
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
          if (node.nodeType === 1) scanSoon(node);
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
      retheme(NS.getEffectiveSettings(settings, location.hostname));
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

  refresh();
})();
