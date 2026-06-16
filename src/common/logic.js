// SafeDark — shared logic used by the background, content script, popup and options.
//
// This file defines no DOM/browser side effects. It only exposes pure helpers on
// the shared `SafeDark` namespace so the same decision logic ("should this page be
// themed right now?") is used everywhere — there is a single source of truth.
//
// It is loaded as a plain script (no ES modules) so it can be shared by content
// scripts, which cannot use `import`. Every SafeDark file attaches to this object.
(function () {
  const SafeDark = (globalThis.SafeDark ||= {});

  // Default settings. `normalizeSettings` merges stored values on top of these so a
  // partially-written or older settings object always becomes complete and valid.
  SafeDark.DEFAULTS = {
    enabled: true, // master on/off
    theme: "dark",
    accentColor: "",
    favoriteThemes: ["dark", "parchment"],
    customThemes: [],
    blocklist: [], // array of host strings that should NOT be themed
    siteThemes: {}, // map of normalized host -> theme id
    siteFixups: {}, // map of normalized host -> local CSS snippet
    backgroundImages: "preserve", // preserve | tint | dim | theme
    mediaMode: "smart", // smart | strict
    readerComfort: false,
    schedule: { enabled: false, from: "20:00", to: "07:00" },
  };

  // Merge stored settings on top of the defaults so the rest of the code can assume
  // every field exists and is the right type.
  SafeDark.normalizeSettings = function (stored) {
    const s = Object.assign({}, SafeDark.DEFAULTS, stored || {});
    s.accentColor = normalizeHexColor(s.accentColor);
    s.favoriteThemes = normalizeStringList(s.favoriteThemes);
    s.customThemes = SafeDark.normalizeCustomThemes
      ? SafeDark.normalizeCustomThemes(s.customThemes)
      : [];
    s.blocklist = Array.isArray(s.blocklist) ? s.blocklist.slice() : [];
    s.siteThemes = normalizeSiteThemes(s.siteThemes);
    s.siteFixups = normalizeHostMap(s.siteFixups);
    s.backgroundImages = ["preserve", "tint", "dim", "theme"].includes(s.backgroundImages)
      ? s.backgroundImages
      : SafeDark.DEFAULTS.backgroundImages;
    s.mediaMode = ["smart", "strict"].includes(s.mediaMode)
      ? s.mediaMode
      : SafeDark.DEFAULTS.mediaMode;
    s.readerComfort = Boolean(s.readerComfort);
    s.schedule = Object.assign({}, SafeDark.DEFAULTS.schedule, s.schedule || {});
    return s;
  };

  function normalizeHexColor(value) {
    const v = String(value || "").trim();
    return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : "";
  }

  function normalizeStringList(value) {
    const out = [];
    const seen = new Set();
    if (!Array.isArray(value)) return out;
    for (const raw of value) {
      const item = String(raw || "").trim();
      if (!item || seen.has(item)) continue;
      seen.add(item);
      out.push(item);
    }
    return out;
  }

  // Normalize a hostname for comparison: lowercase, drop a leading "www.".
  function normHost(host) {
    return String(host || "").toLowerCase().replace(/^www\./, "");
  }
  SafeDark.normHost = normHost;

  function normalizeSiteThemes(siteThemes) {
    const out = {};
    if (!siteThemes || typeof siteThemes !== "object" || Array.isArray(siteThemes)) {
      return out;
    }
    for (const [rawHost, rawTheme] of Object.entries(siteThemes)) {
      const host = normHost(rawHost);
      const theme = String(rawTheme || "").trim();
      if (host && theme) out[host] = theme;
    }
    return out;
  }

  function normalizeHostMap(map) {
    const out = {};
    if (!map || typeof map !== "object" || Array.isArray(map)) return out;
    for (const [rawHost, rawValue] of Object.entries(map)) {
      const host = normHost(rawHost);
      const value = String(rawValue || "").trim();
      if (host && value) out[host] = value.slice(0, 20000);
    }
    return out;
  }

  SafeDark.getSiteTheme = function (settings, host) {
    const s = SafeDark.normalizeSettings(settings);
    const theme = s.siteThemes[normHost(host)];
    if (!theme) return null;
    if (SafeDark.themeExists && !SafeDark.themeExists(theme, s)) return null;
    return theme;
  };

  SafeDark.getEffectiveSettings = function (settings, host) {
    const s = SafeDark.normalizeSettings(settings);
    const siteTheme = SafeDark.getSiteTheme(s, host);
    return siteTheme ? SafeDark.normalizeSettings(Object.assign({}, s, { theme: siteTheme })) : s;
  };

  SafeDark.getSiteFixupCss = function (settings, host) {
    const s = SafeDark.normalizeSettings(settings);
    return s.siteFixups[normHost(host)] || "";
  };

  // A page is blocklisted if its host equals a blocklist entry or is a subdomain of
  // one. So an entry of "example.com" also covers "news.example.com".
  SafeDark.hostMatchesBlocklist = function (host, blocklist) {
    const h = normHost(host);
    return (blocklist || []).some((raw) => {
      const entry = normHost(raw);
      return entry && (h === entry || h.endsWith("." + entry));
    });
  };

  // Convert the blocklist into match patterns suitable for `excludeMatches` so the
  // content script is never registered/injected on excepted sites at all.
  SafeDark.blocklistToExcludeMatches = function (blocklist) {
    const out = [];
    for (const raw of blocklist || []) {
      const entry = normHost(raw);
      if (!entry) continue;
      out.push("*://" + entry + "/*", "*://*." + entry + "/*");
    }
    return out;
  };

  function parseHM(str) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || "").trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }
  SafeDark.parseHM = parseHM;

  // Is `date` inside the schedule's active window? When the schedule is disabled the
  // window is "always" (returns true). Handles overnight windows (e.g. 20:00→07:00).
  SafeDark.isWithinSchedule = function (schedule, date) {
    if (!schedule || !schedule.enabled) return true;
    const from = parseHM(schedule.from);
    const to = parseHM(schedule.to);
    if (from == null || to == null || from === to) return true; // misconfigured → no constraint
    const now = date.getHours() * 60 + date.getMinutes();
    return from < to ? now >= from && now < to : now >= from || now < to;
  };

  // The one decision function: should THIS host be themed at THIS moment?
  SafeDark.shouldDarken = function (settings, host, date) {
    const s = SafeDark.normalizeSettings(settings);
    if (!s.enabled) return false;
    if (SafeDark.hostMatchesBlocklist(host, s.blocklist)) return false;
    return SafeDark.isWithinSchedule(s.schedule, date || new Date());
  };

  // Should the extension be injecting on new page loads at all right now? (Ignores
  // the per-site blocklist, which is handled via excludeMatches.) Used by the
  // background to decide whether to register the content script.
  SafeDark.isGloballyActive = function (settings, date) {
    const s = SafeDark.normalizeSettings(settings);
    return s.enabled && SafeDark.isWithinSchedule(s.schedule, date || new Date());
  };
})();
