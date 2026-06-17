// SafeDark — popup controller. Reads/writes local settings; all live updates happen
// because the background and content scripts watch storage.onChanged.
(function () {
  const NS = globalThis.SafeDark;
  const $ = (id) => document.getElementById(id);

  const els = {
    enabled: $("enabled"),
    theme: $("theme"),
    themeScope: $("themeScope"),
    themeDefault: $("themeDefault"),
    themeReset: $("themeReset"),
    themePreview: $("themePreview"),
    favoriteThemes: $("favoriteThemes"),
    favoriteToggle: $("favoriteToggle"),
    accentColor: $("accentColor"),
    accentReset: $("accentReset"),
    backgroundImages: $("backgroundImages"),
    strictMedia: $("strictMedia"),
    readerComfort: $("readerComfort"),
    siteHost: $("siteHost"),
    siteToggle: $("siteToggle"),
    exportThemes: $("exportThemes"),
    importThemes: $("importThemes"),
    themeFile: $("themeFile"),
    siteFixup: $("siteFixup"),
    saveFixup: $("saveFixup"),
    reportPage: $("reportPage"),
    reportScramble: $("reportScramble"),
    reportStatus: $("reportStatus"),
    openOptions: $("openOptions"),
  };

  let currentHost = null;
  let lastSettings = NS.DEFAULTS;

  // Runs IN the active page (via scripting.executeScript). Must be fully
  // self-contained — it can't reference anything in the popup's scope. It walks the
  // page (including open shadow roots and same-origin iframes), flags text whose
  // contrast against its background is too low to read, and saves a LOCAL JSON file.
  // Deliberately captures only structure, colors, and obfuscated text previews —
  // never raw page text, input values, URLs with query strings, or secrets.
  function collectDiagnostics(meta, scramble) {
    // --- privacy: detect & (optionally) scramble identifying strings ----------
    // Only a few captured fields can hold personal data (URL path, title, element
    // id/class, image URLs). We flag PII patterns in them so the user is warned,
    // and — when `scramble` is on — replace them with same-shape gibberish so a
    // shared report has no meaning. Diagnostic signal (colors/contrast/attributes)
    // is never scrambled.
    var scrambleCache = {};
    function randChar(set) { return set.charAt(Math.floor(Math.random() * set.length)); }
    function scrambleString(s) {
      if (s == null) return s;
      s = String(s);
      if (!s) return s;
      if (scrambleCache[s] != null) return scrambleCache[s];
      var out = "";
      for (var i = 0; i < s.length; i++) {
        var ch = s.charAt(i);
        if (ch >= "a" && ch <= "z") out += randChar("abcdefghijklmnopqrstuvwxyz");
        else if (ch >= "A" && ch <= "Z") out += randChar("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
        else if (ch >= "0" && ch <= "9") out += randChar("0123456789");
        else out += ch; // keep separators/punctuation so structure stays legible
      }
      scrambleCache[s] = out; // consistent within a report; new each report (not reversible)
      return out;
    }
    var PII_CHECKS = [
      ["email", /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i],
      ["phone", /(?:\+?\d[\s().-]?){9,}/],
      ["ssn", /\b\d{3}-\d{2}-\d{4}\b/],
      ["credit-card", /\b(?:\d[ -]?){13,16}\b/],
      ["ip-address", /\b\d{1,3}(?:\.\d{1,3}){3}\b/],
      ["uuid", /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i],
      ["token", /\b[A-Za-z0-9_-]{24,}\b/],
      ["long-number", /\b\d{5,}\b/],
    ];
    var piiTally = {};
    function detectPII(s) {
      var found = [];
      if (!s) return found;
      for (var i = 0; i < PII_CHECKS.length; i++) {
        if (PII_CHECKS[i][1].test(s)) found.push(PII_CHECKS[i][0]);
      }
      return found;
    }
    function note(types) {
      for (var i = 0; i < types.length; i++) piiTally[types[i]] = (piiTally[types[i]] || 0) + 1;
    }
    function clean(value) {
      if (value == null) return value;
      var s = String(value);
      note(detectPII(s));
      return scramble ? scrambleString(s) : s;
    }
    function cleanBgImage(s) {
      if (!s || s === "none") return s;
      note(detectPII(s));
      if (!scramble) return s;
      // Scramble only url(...) payloads; keep gradient()/color values (debug signal).
      return s.replace(/url\((['"]?)([^'")]*)\1\)/gi, function (m, q, inner) {
        return "url(" + q + scrambleString(inner) + q + ")";
      });
    }

    function parseRGB(v) {
      if (!v) return null;
      var m = /rgba?\(([^)]+)\)/i.exec(v);
      if (!m) return null;
      var p = m[1].split(/[,\s/]+/).filter(Boolean).map(parseFloat);
      if (p.length < 3 || p.slice(0, 3).some(function (x) { return !isFinite(x); })) return null;
      return { r: p[0], g: p[1], b: p[2], a: p.length >= 4 && isFinite(p[3]) ? p[3] : 1 };
    }
    function lum(c) {
      function ch(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
      return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
    }
    function contrast(a, b) { return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }
    function rgbStr(c) { return "rgb(" + Math.round(c.r) + "," + Math.round(c.g) + "," + Math.round(c.b) + ")"; }

    function effectiveBg(el) {
      var node = el, depth = 0;
      while (node && node.nodeType === 1 && depth < 24) {
        var cs;
        try { cs = getComputedStyle(node); } catch (e) { break; }
        var c = parseRGB(cs.backgroundColor);
        if (c && c.a > 0.1) return c;
        node = node.parentElement || (node.getRootNode && node.getRootNode().host) || null;
        depth++;
      }
      return parseRGB(getComputedStyle(document.body || document.documentElement).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
    }
    function safedarkAttrs(el) {
      var out = [];
      for (var i = 0; i < el.attributes.length; i++) {
        if (el.attributes[i].name.indexOf("data-safedark") === 0) out.push(el.attributes[i].name);
      }
      return out;
    }
    function safedarkInline(el) {
      var out = {};
      var props = ["background-color", "color", "border-color", "background-image", "box-shadow"];
      for (var i = 0; i < props.length; i++) {
        var v = el.style.getPropertyValue(props[i]);
        if (v && el.style.getPropertyPriority(props[i]) === "important") out[props[i]] = v.slice(0, 80);
      }
      return out;
    }
    function hasDirectText(el) {
      for (var i = 0; i < el.childNodes.length; i++) {
        var n = el.childNodes[i];
        if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim().length) return true;
      }
      return false;
    }
    function describe(el) {
      return {
        tag: el.tagName ? el.tagName.toLowerCase() : "?",
        id: clean((el.id || "").slice(0, 60)),
        class: clean((typeof el.className === "string" ? el.className : "").trim().slice(0, 120)),
      };
    }
    function textPreview(el) {
      var text = String(el.textContent || "").replace(/\s+/g, " ").trim();
      if (!text) return "";
      note(detectPII(text));
      return scrambleString(text.slice(0, 96));
    }
    function textStats(el) {
      var text = String(el.textContent || "").replace(/\s+/g, " ").trim();
      return {
        length: text.length,
        words: text ? text.split(/\s+/).length : 0,
        preview: textPreview(el),
      };
    }
    function hasAnyText(el) {
      return String(el.textContent || "").trim().length > 0;
    }
    function hasTextChildElement(el) {
      for (var i = 0; i < el.children.length; i++) {
        if (hasAnyText(el.children[i])) return true;
      }
      return false;
    }
    function isUsefulTextSample(el) {
      if (!hasAnyText(el)) return false;
      if (hasDirectText(el)) return true;
      return el.children.length > 0 && el.children.length <= 3 && !hasTextChildElement(el);
    }
    function attrCount(summary, attrs) {
      for (var i = 0; i < attrs.length; i++) {
        summary.safedarkAttrCounts[attrs[i]] = (summary.safedarkAttrCounts[attrs[i]] || 0) + 1;
      }
    }
    function styleSnapshot(cs) {
      return {
        display: cs.display,
        visibility: cs.visibility,
        opacity: cs.opacity,
        position: cs.position,
        zIndex: cs.zIndex,
        overflow: cs.overflow,
        pointerEvents: cs.pointerEvents,
        fontSize: cs.fontSize,
        lineHeight: cs.lineHeight,
        color: cs.color,
        backgroundColor: cs.backgroundColor,
        backgroundImage: cs.backgroundImage !== "none" ? cleanBgImage(cs.backgroundImage.slice(0, 160)).slice(0, 120) : "none",
        filter: cs.filter !== "none" ? cs.filter.slice(0, 80) : "none",
        transform: cs.transform !== "none" ? cs.transform.slice(0, 80) : "none",
        clipPath: cs.clipPath !== "none" ? cs.clipPath.slice(0, 80) : "none",
      };
    }
    function elementAtCenter(el, rect) {
      var doc = el.ownerDocument || document;
      var win = doc.defaultView || window;
      var x = Math.max(0, Math.min(win.innerWidth - 1, rect.left + rect.width / 2));
      var y = Math.max(0, Math.min(win.innerHeight - 1, rect.top + rect.height / 2));
      try {
        return doc.elementFromPoint(x, y);
      } catch (e) {
        return null;
      }
    }
    function coverInfo(el, rect) {
      if (rect.width < 1 || rect.height < 1) return null;
      var top = elementAtCenter(el, rect);
      if (!top || top === el || el.contains(top)) return null;
      return {
        el: describe(top),
        safedarkAttrs: safedarkAttrs(top),
      };
    }
    function nearestSafedarkAncestor(el) {
      var node = el.parentElement, depth = 0;
      while (node && node.nodeType === 1 && depth < 8) {
        var attrs = safedarkAttrs(node);
        if (attrs.length) return { depth: depth + 1, el: describe(node), safedarkAttrs: attrs, safedarkInline: safedarkInline(node) };
        node = node.parentElement || (node.getRootNode && node.getRootNode().host) || null;
        depth++;
      }
      return null;
    }

    var problems = [];
    var renderSamples = [];
    var renderSummary = {
      textElements: 0,
      directTextElements: 0,
      sampledTextElements: 0,
      zeroRectTextElements: 0,
      hiddenTextElements: 0,
      lowOpacityTextElements: 0,
      coveredTextElements: 0,
      safedarkAttrCounts: {},
    };
    var scanned = 0;
    var MAX = 60;
    var MAX_RENDER_SAMPLES = 120;

    function scanRoot(root, context) {
      var stack = [root];
      while (stack.length) {
        var node = stack.pop();
        if (!node || node.nodeType !== 1) continue;
        scanned++;
        if (node.shadowRoot) {
          var sk = node.shadowRoot.children;
          for (var i = sk.length - 1; i >= 0; i--) stack.push(sk[i]);
        }
        var ck = node.children;
        for (var j = ck.length - 1; j >= 0; j--) stack.push(ck[j]);

        var nodeAttrs = safedarkAttrs(node);
        if (nodeAttrs.length) attrCount(renderSummary, nodeAttrs);

        var hasDirect = hasDirectText(node);
        var usefulSample = isUsefulTextSample(node);
        if (usefulSample) renderSummary.textElements++;
        if (hasDirect) renderSummary.directTextElements++;

        var cs;
        try { cs = getComputedStyle(node); } catch (e) { continue; }
        if (usefulSample && (cs.visibility === "hidden" || cs.display === "none")) renderSummary.hiddenTextElements++;
        if (usefulSample && parseFloat(cs.opacity) < 0.2) renderSummary.lowOpacityTextElements++;
        if (cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity) === 0) continue;
        var fg = parseRGB(cs.color);
        if (!fg || fg.a < 0.1) continue;
        var rect;
        try { rect = node.getBoundingClientRect(); } catch (e) { continue; }
        if (usefulSample && (rect.width < 4 || rect.height < 4)) renderSummary.zeroRectTextElements++;
        if (rect.width < 4 || rect.height < 4) continue;
        var bg = effectiveBg(node);
        var ratio = contrast(lum(fg), lum(bg));
        var coveredBy = usefulSample ? coverInfo(node, rect) : null;
        if (coveredBy) renderSummary.coveredTextElements++;
        if (usefulSample && renderSamples.length < MAX_RENDER_SAMPLES) {
          renderSummary.sampledTextElements++;
          renderSamples.push({
            context: context,
            el: describe(node),
            text: textStats(node),
            rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
            contrast: Math.round(ratio * 100) / 100,
            effectiveBackground: rgbStr(bg),
            style: styleSnapshot(cs),
            safedarkAttrs: nodeAttrs,
            safedarkInline: safedarkInline(node),
            nearestSafedarkAncestor: nearestSafedarkAncestor(node),
            coveredBy: coveredBy,
          });
        }
        if (problems.length >= MAX || !hasDirect) continue;
        if (ratio < 3.0) {
          problems.push({
            context: context,
            el: describe(node),
            color: cs.color,
            effectiveBackground: rgbStr(bg),
            contrast: Math.round(ratio * 100) / 100,
            backgroundImage: cs.backgroundImage !== "none" ? cleanBgImage(cs.backgroundImage.slice(0, 160)).slice(0, 120) : "none",
            safedarkAttrs: nodeAttrs,
            safedarkInline: safedarkInline(node),
            rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
          });
        }
      }
    }

    scanRoot(document.documentElement, "main");
    var frames = document.querySelectorAll("iframe");
    for (var f = 0; f < frames.length; f++) {
      try {
        var doc = frames[f].contentDocument;
        if (doc && doc.documentElement) scanRoot(doc.documentElement, "iframe");
      } catch (e) { /* cross-origin frame — not accessible, skip */ }
    }

    var rootBg = effectiveBg(document.body || document.documentElement);
    note(detectPII(location.pathname)); // host is kept (public); flag the path
    var report = {
      safedarkDiagnostic: 1,
      generatedAt: new Date().toISOString(),
      // Host is always kept (it's public and needed to know which site broke); the
      // path is scrambled when requested.
      url: location.origin + (scramble ? scrambleString(location.pathname) : location.pathname),
      title: clean((document.title || "").slice(0, 80)),
      viewport: { w: window.innerWidth, h: window.innerHeight },
      safedarkActive: !!document.getElementById("__safedark_style"),
      pageRootBackground: rgbStr(rootBg),
      pageRootBackgroundLuminance: Math.round(lum(rootBg) * 1000) / 1000,
      settings: meta,
      privacy: {
        scrambled: !!scramble,
        detectedTypes: Object.keys(piiTally),
        detectedCounts: piiTally,
        note: scramble
          ? "Identifying strings (URL path, title, ids, classes, image URLs) were scrambled — structure preserved, meaning removed. Colors, contrast and attributes are raw diagnostic signal and are NOT scrambled."
          : "FULL report — identifying strings were NOT scrambled. Review before sharing.",
      },
      elementsScanned: scanned,
      lowContrastCount: problems.length,
      problems: problems,
      renderSummary: renderSummary,
      renderSamples: renderSamples,
    };

    // Returned to the popup (via executeScript), which bundles it together with the
    // on/off screenshots into one self-contained HTML report. Plain JSON — it
    // serializes cleanly across the executeScript boundary.
    return report;
  }

  async function getCurrentHost() {
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab && /^https?:\/\//i.test(tab.url || "")) return new URL(tab.url).hostname;
    } catch (e) {
      /* ignore */
    }
    return null;
  }

  function themeTitle(theme) {
    return `${theme.name}\n${Object.entries(theme.colors)
      .map(([key, value]) => `${key}: ${value}`)
      .join("\n")}`;
  }

  function renderSwatches(container, theme) {
    container.textContent = "";
    const colors = ["background", "surface", "control", "text", "link", "border"];
    for (const key of colors) {
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.background = theme.colors[key];
      swatch.title = `${key}: ${theme.colors[key]}`;
      container.appendChild(swatch);
    }
  }

  function addThemeOption(parent, theme) {
    const opt = document.createElement("option");
    opt.value = theme.id;
    opt.textContent = theme.name;
    opt.title = themeTitle(theme);
    parent.appendChild(opt);
  }

  function renderThemeOptions(settings) {
    const selected = els.theme.value;
    const themes = NS.getAvailableThemes(settings);
    const favorites = new Set(settings.favoriteThemes);
    els.theme.textContent = "";

    const favoriteThemes = themes.filter((theme) => favorites.has(theme.id));
    if (favoriteThemes.length) {
      const group = document.createElement("optgroup");
      group.label = "Favorites";
      favoriteThemes.forEach((theme) => addThemeOption(group, theme));
      els.theme.appendChild(group);
    }

    for (const groupDef of NS.THEME_GROUPS || []) {
      const group = document.createElement("optgroup");
      group.label = groupDef.name;
      themes
        .filter((theme) => theme.mode === groupDef.id && !theme.custom)
        .forEach((theme) => addThemeOption(group, theme));
      els.theme.appendChild(group);
    }

    const custom = themes.filter((theme) => theme.custom);
    if (custom.length) {
      const group = document.createElement("optgroup");
      group.label = "Custom themes";
      custom.forEach((theme) => addThemeOption(group, theme));
      els.theme.appendChild(group);
    }

    if (themes.some((theme) => theme.id === selected)) els.theme.value = selected;
  }

  function renderFavoriteButtons(settings) {
    const themes = NS.getAvailableThemes(settings);
    const byId = new Map(themes.map((theme) => [theme.id, theme]));
    els.favoriteThemes.textContent = "";
    for (const id of settings.favoriteThemes) {
      const theme = byId.get(id);
      if (!theme) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "favorite-theme";
      btn.title = themeTitle(theme);
      for (const key of ["background", "surface", "text", "link"]) {
        const stripe = document.createElement("span");
        stripe.style.background = theme.colors[key];
        btn.appendChild(stripe);
      }
      btn.addEventListener("click", () => selectTheme(theme.id));
      els.favoriteThemes.appendChild(btn);
    }
  }

  function render(settings) {
    lastSettings = settings;
    const effective = currentHost ? NS.getEffectiveSettings(settings, currentHost) : settings;
    const siteTheme = currentHost ? NS.getSiteTheme(settings, currentHost) : null;
    const theme = NS.getTheme(effective.theme, settings);
    const favorite = settings.favoriteThemes.includes(theme.id);

    renderThemeOptions(settings);
    els.enabled.checked = settings.enabled;
    els.theme.value = theme.id;
    els.themeScope.textContent = currentHost ? (siteTheme ? "saved here" : "default") : "default";
    els.themeReset.disabled = !currentHost || !siteTheme;
    els.themeDefault.disabled = !els.theme.value;
    els.favoriteToggle.textContent = favorite ? "★" : "☆";
    els.favoriteToggle.classList.toggle("active", favorite);
    els.favoriteToggle.title = favorite ? "Remove favorite" : "Add favorite";
    els.accentColor.value = settings.accentColor || theme.colors.link;
    els.backgroundImages.value = settings.backgroundImages;
    els.strictMedia.checked = settings.mediaMode === "strict";
    els.readerComfort.checked = settings.readerComfort;
    els.siteFixup.value = currentHost ? NS.getSiteFixupCss(settings, currentHost) : "";
    els.siteFixup.disabled = !currentHost;
    els.saveFixup.disabled = !currentHost;
    document.body.classList.toggle("off", !settings.enabled);

    renderSwatches(els.themePreview, theme);
    renderFavoriteButtons(settings);

    if (currentHost) {
      els.siteHost.textContent = currentHost;
      const blocked = NS.hostMatchesBlocklist(currentHost, settings.blocklist);
      els.siteToggle.textContent = blocked ? "Enable here" : "Disable here";
      els.siteToggle.disabled = false;
    } else {
      els.siteHost.textContent = "(not a web page)";
      els.siteToggle.disabled = true;
    }
  }

  async function selectTheme(theme) {
    if (currentHost) {
      await NS.saveSiteTheme(currentHost, theme);
    } else {
      await NS.saveSettings({ theme });
    }
  }

  async function toggleFavorite() {
    const settings = await NS.getSettings();
    const id = els.theme.value;
    const favorites = settings.favoriteThemes.includes(id)
      ? settings.favoriteThemes.filter((theme) => theme !== id)
      : settings.favoriteThemes.concat(id);
    await NS.saveSettings({ favoriteThemes: favorites });
  }

  async function exportThemes() {
    const settings = await NS.getSettings();
    const payload = {
      safeDarkThemesVersion: 1,
      accentColor: settings.accentColor,
      favoriteThemes: settings.favoriteThemes,
      customThemes: settings.customThemes,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "safedark-themes.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(file);
    });
  }

  async function importThemes(file) {
    if (!file) return;
    const payload = JSON.parse(await readFile(file));
    const imported = Array.isArray(payload) ? payload : payload.customThemes;
    const customThemes = NS.normalizeCustomThemes(imported || []);
    const settings = await NS.getSettings();
    const existing = new Map(settings.customThemes.map((theme) => [theme.id, theme]));
    for (const theme of customThemes) existing.set(theme.id, theme);
    await NS.saveSettings({
      customThemes: Array.from(existing.values()),
      accentColor: payload.accentColor || settings.accentColor,
      favoriteThemes: payload.favoriteThemes || settings.favoriteThemes,
    });
  }

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Screenshot of the tab's visible viewport (CSS px), matching the diagnostic's
  // viewport-relative `rect` coordinates. JPEG keeps the bundled file email-sized.
  // Needs only the <all_urls> host permission, which the extension already holds.
  function captureViewport(windowId) {
    return browser.tabs.captureVisibleTab(windowId, { format: "jpeg", quality: 85 });
  }

  function downloadBlob(content, type, filename) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  }

  // Build ONE self-contained .html the tester can double-click: a before/after slider
  // of the two screenshots plus the full diagnostic JSON embedded inline (viewable and
  // re-downloadable from within the page). No external resources, works offline.
  function buildReportHtml(report, onShot, offShot, label) {
    const host = escapeHtml(label);
    const mode = escapeHtml((report.settings && report.settings.mode) || "?");
    const theme = escapeHtml((report.settings && report.settings.theme) || "?");
    const when = escapeHtml(report.generatedAt || "");
    const note = escapeHtml((report.privacy && report.privacy.note) || "");
    const probs = report.lowContrastCount || 0;
    const scanned = report.elementsScanned || 0;
    const active = !!report.safedarkActive;
    // Escape `<` so the JSON can't terminate the <script> element early.
    const jsonEmbed = JSON.stringify(report, null, 2).replace(/</g, "\\u003c");

    const view = active && offShot
      ? `<div class="compare" id="cmp">
        <img class="base" src="${onShot}" alt="SafeDark on">
        <div class="overlay" id="ov"><img id="imgOff" src="${offShot}" alt="SafeDark off"></div>
        <div class="divider" id="dv"></div>
        <span class="tag tag-l">SafeDark OFF</span>
        <span class="tag tag-r">SafeDark ON</span>
        <input type="range" min="0" max="100" value="55" id="sl" aria-label="Compare on/off">
      </div>
      <p class="muted">Drag the slider to compare SafeDark off (left) vs on (right).</p>`
      : `<div class="single"><img src="${onShot}" alt="page"></div>
      <p class="muted">SafeDark was not actively theming this page, so there is no on/off difference to compare.</p>`;

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SafeDark report — ${host}</title>
<style>
:root { color-scheme: dark; }
body { margin:0; font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; background:#15171c; color:#e7e9ee; }
.wrap { max-width:980px; margin:0 auto; padding:24px 20px 64px; }
h1 { font-size:18px; margin:0 0 2px; }
.sub { color:#9aa3b2; margin:0 0 18px; }
.facts { display:flex; flex-wrap:wrap; gap:8px 18px; margin:0 0 16px; color:#c7ccd6; }
.facts b { color:#fff; font-weight:600; }
.badge { display:inline-block; padding:1px 8px; border-radius:999px; font-size:12px; }
.badge.on { background:#1f7a3d; color:#fff; } .badge.off { background:#5a3a1f; color:#fff; }
.compare { position:relative; width:100%; border:1px solid #2a2e37; border-radius:10px; overflow:hidden; user-select:none; }
.compare img { display:block; width:100%; }
.compare .overlay { position:absolute; inset:0; width:55%; overflow:hidden; }
.compare .overlay img { width:var(--cw,100%); max-width:none; }
.compare .divider { position:absolute; top:0; bottom:0; left:55%; width:2px; background:#fff; box-shadow:0 0 0 1px rgba(0,0,0,.4); pointer-events:none; }
.compare input[type=range] { position:absolute; inset:0; width:100%; height:100%; margin:0; opacity:0; cursor:ew-resize; }
.tag { position:absolute; top:8px; font-size:11px; padding:2px 7px; border-radius:6px; background:rgba(0,0,0,.6); color:#fff; pointer-events:none; }
.tag-l { left:8px; } .tag-r { right:8px; }
.single img { width:100%; border:1px solid #2a2e37; border-radius:10px; display:block; }
.muted { color:#9aa3b2; }
details { margin-top:20px; border:1px solid #2a2e37; border-radius:10px; }
summary { cursor:pointer; padding:12px 14px; font-weight:600; }
.jsonbar { padding:0 14px 12px; }
button { font:inherit; background:#2b6cb0; color:#fff; border:0; padding:7px 12px; border-radius:7px; cursor:pointer; }
pre { margin:0; padding:14px; background:#0e1014; color:#cfe; overflow:auto; max-height:60vh; border-top:1px solid #2a2e37; font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace; }
</style>
</head>
<body>
<div class="wrap">
  <h1>SafeDark display report</h1>
  <p class="sub">${host} · ${when}</p>
  <div class="facts">
    <span>SafeDark <span class="badge ${active ? "on" : "off"}">${active ? "active" : "inactive"}</span></span>
    <span>mode <b>${mode}</b></span>
    <span>theme <b>${theme}</b></span>
    <span><b>${probs}</b> hard-to-read of <b>${scanned}</b> scanned</span>
  </div>
  ${view}
  <p class="muted">${note}</p>
  <details>
    <summary>Diagnostic data (JSON)</summary>
    <div class="jsonbar"><button id="dl">Download diagnostic.json</button></div>
    <pre id="json"></pre>
  </details>
</div>
<script type="application/json" id="diag">${jsonEmbed}</script>
<script>
(function () {
  var data = JSON.parse(document.getElementById("diag").textContent);
  document.getElementById("json").textContent = JSON.stringify(data, null, 2);
  document.getElementById("dl").addEventListener("click", function () {
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var u = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = u; a.download = "safedark-diagnostic.json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 2000);
  });
  var cmp = document.getElementById("cmp");
  if (cmp) {
    var ov = document.getElementById("ov"), dv = document.getElementById("dv"),
        sl = document.getElementById("sl"), off = document.getElementById("imgOff");
    function size() { cmp.style.setProperty("--cw", cmp.clientWidth + "px"); }
    function set(v) { ov.style.width = v + "%"; dv.style.left = v + "%"; }
    sl.addEventListener("input", function () { set(sl.value); });
    window.addEventListener("resize", size);
    if (off.complete) size(); else off.addEventListener("load", size);
    size(); set(sl.value);
  }
})();
</script>
</body>
</html>`;
  }

  function comparableDiagnostics(report) {
    if (!report) return null;
    return {
      safedarkActive: report.safedarkActive,
      pageRootBackground: report.pageRootBackground,
      pageRootBackgroundLuminance: report.pageRootBackgroundLuminance,
      elementsScanned: report.elementsScanned,
      lowContrastCount: report.lowContrastCount,
      problems: report.problems || [],
      renderSummary: report.renderSummary || null,
      renderSamples: report.renderSamples || [],
    };
  }

  async function reportPage() {
    els.reportStatus.classList.remove("warn");
    els.reportStatus.textContent = "Capturing…";
    let tabId = null;
    let reverted = false;
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab || !/^https?:/i.test(tab.url || "")) {
        els.reportStatus.textContent = "Open a normal web page first.";
        return;
      }
      tabId = tab.id;
      const settings = await NS.getSettings();
      const effective = NS.getEffectiveSettings(settings, currentHost || "");
      const meta = {
        version: browser.runtime.getManifest().version,
        theme: effective.theme,
        mode: NS.getThemeMode(effective),
        siteThemeSaved: currentHost ? Boolean(NS.getSiteTheme(settings, currentHost)) : false,
        blocklisted: currentHost ? NS.hostMatchesBlocklist(currentHost, settings.blocklist) : false,
        backgroundImages: settings.backgroundImages,
        mediaMode: settings.mediaMode,
        readerComfort: settings.readerComfort,
        accentColor: settings.accentColor || null,
      };
      const scramble = els.reportScramble.checked;

      // 1) Themed screenshot + diagnostic scan (page is in its normal, themed state).
      const onShot = await captureViewport(tab.windowId);
      const results = await browser.scripting.executeScript({
        target: { tabId: tab.id },
        func: collectDiagnostics,
        args: [meta, scramble],
      });
      const report = results && results[0] && results[0].result;
      if (!report) {
        els.reportStatus.textContent = "Couldn't scan this page.";
        return;
      }

      // 2) Un-themed screenshot — only meaningful when SafeDark is actually theming here.
      let offShot = null;
      if (report.safedarkActive) {
        els.reportStatus.textContent = "Capturing off-state…";
        reverted = true;
        await browser.tabs.sendMessage(tab.id, { type: "safedark:capture-revert" });
        await delay(140); // let all frames repaint before the grab
        offShot = await captureViewport(tab.windowId);
        const offResults = await browser.scripting.executeScript({
          target: { tabId: tab.id },
          func: collectDiagnostics,
          args: [meta, scramble],
        });
        const offReport = offResults && offResults[0] && offResults[0].result;
        if (offReport) report.offState = comparableDiagnostics(offReport);
        await browser.tabs.sendMessage(tab.id, { type: "safedark:capture-restore" });
        reverted = false;
      }

      // 3) Bundle everything into one self-contained HTML file.
      els.reportStatus.textContent = "Building report…";
      const html = buildReportHtml(report, onShot, offShot, currentHost || tab.url);
      downloadBlob(
        html,
        "text/html",
        "safedark-report-" + (currentHost || "page") + "-" + Date.now() + ".html"
      );

      const found = (report.privacy.detectedTypes || []).join(", ");
      let msg =
        "Saved — " + report.lowContrastCount + " hard-to-read element" +
        (report.lowContrastCount === 1 ? "" : "s") + ", " +
        (offShot ? "on+off screenshots" : "screenshot") + " bundled. Open the file to review/share.";
      if (report.privacy.scrambled) {
        if (found) msg += " Scrambled possible " + found + ".";
      } else {
        els.reportStatus.classList.add("warn");
        msg += found
          ? " ⚠ FULL report may contain " + found + " — review before sharing."
          : " ⚠ FULL (unscrambled) report — review before sharing.";
      }
      els.reportStatus.textContent = msg;
    } catch (e) {
      els.reportStatus.textContent = "Failed: " + (e && e.message ? e.message : e);
    } finally {
      // If we removed theming but never made it back to the restore step, put it back.
      if (reverted && tabId != null) {
        try {
          await browser.tabs.sendMessage(tabId, { type: "safedark:capture-restore" });
        } catch (e) { /* page will also re-theme on next reload/settings change */ }
      }
    }
  }

  async function saveSiteFixup() {
    if (!currentHost) return;
    const settings = await NS.getSettings();
    const siteFixups = Object.assign({}, settings.siteFixups);
    const host = NS.normHost(currentHost);
    const css = els.siteFixup.value.trim();
    if (css) siteFixups[host] = css;
    else delete siteFixups[host];
    await NS.saveSettings({ siteFixups });
  }

  async function init() {
    currentHost = await getCurrentHost();
    render(await NS.getSettings());
  }

  els.enabled.addEventListener("change", () =>
    NS.saveSettings({ enabled: els.enabled.checked })
  );

  els.theme.addEventListener("change", () => selectTheme(els.theme.value));
  els.themeDefault.addEventListener("click", () => NS.saveSettings({ theme: els.theme.value }));
  els.themeReset.addEventListener("click", () => {
    if (currentHost) NS.clearSiteTheme(currentHost);
  });
  els.favoriteToggle.addEventListener("click", toggleFavorite);
  els.accentColor.addEventListener("input", () =>
    NS.saveSettings({ accentColor: els.accentColor.value })
  );
  els.accentReset.addEventListener("click", () => NS.saveSettings({ accentColor: "" }));
  els.backgroundImages.addEventListener("change", () =>
    NS.saveSettings({ backgroundImages: els.backgroundImages.value })
  );
  els.strictMedia.addEventListener("change", () =>
    NS.saveSettings({ mediaMode: els.strictMedia.checked ? "strict" : "smart" })
  );
  els.readerComfort.addEventListener("change", () =>
    NS.saveSettings({ readerComfort: els.readerComfort.checked })
  );
  els.exportThemes.addEventListener("click", exportThemes);
  els.importThemes.addEventListener("click", () => els.themeFile.click());
  els.themeFile.addEventListener("change", () => {
    importThemes(els.themeFile.files && els.themeFile.files[0]).catch(() => {});
    els.themeFile.value = "";
  });
  els.saveFixup.addEventListener("click", saveSiteFixup);
  els.reportPage.addEventListener("click", reportPage);

  els.siteToggle.addEventListener("click", async () => {
    if (!currentHost) return;
    const s = await NS.getSettings();
    const host = NS.normHost(currentHost);
    const blocked = NS.hostMatchesBlocklist(currentHost, s.blocklist);
    let blocklist;
    if (blocked) {
      blocklist = s.blocklist.filter((e) => {
        const n = NS.normHost(e);
        return !(host === n || host.endsWith("." + n));
      });
    } else {
      blocklist = s.blocklist.concat(host);
    }
    await NS.saveSettings({ blocklist });
  });

  els.openOptions.addEventListener("click", () => {
    browser.runtime.openOptionsPage();
    window.close();
  });

  NS.onSettingsChanged((settings) => render(settings));

  init();
})();
