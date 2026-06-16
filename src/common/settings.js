// SafeDark — settings persistence helpers (Firefox `browser.storage.local`).
//
// Everything is stored locally; nothing is ever synced to a server or sent off the
// device. `getSettings` always returns a complete, normalized settings object.
(function () {
  const SafeDark = (globalThis.SafeDark ||= {});
  const KEY = "settings";

  SafeDark.SETTINGS_KEY = KEY;

  SafeDark.getSettings = async function () {
    const data = await browser.storage.local.get(KEY);
    return SafeDark.normalizeSettings(data[KEY]);
  };

  // Merge a partial patch into the stored settings and persist it.
  SafeDark.saveSettings = async function (patch) {
    const current = await SafeDark.getSettings();
    const next = SafeDark.normalizeSettings(Object.assign({}, current, patch));
    await browser.storage.local.set({ [KEY]: next });
    return next;
  };

  SafeDark.saveSiteTheme = async function (host, theme) {
    const current = await SafeDark.getSettings();
    const key = SafeDark.normHost(host);
    if (!key || (SafeDark.themeExists && !SafeDark.themeExists(theme, current))) return current;

    const siteThemes = Object.assign({}, current.siteThemes);
    siteThemes[key] = theme;
    return SafeDark.saveSettings({ siteThemes });
  };

  SafeDark.clearSiteTheme = async function (host) {
    const current = await SafeDark.getSettings();
    const key = SafeDark.normHost(host);
    if (!key) return current;

    const siteThemes = Object.assign({}, current.siteThemes);
    delete siteThemes[key];
    return SafeDark.saveSettings({ siteThemes });
  };

  // Subscribe to changes of the settings object. Returns an unsubscribe function.
  SafeDark.onSettingsChanged = function (cb) {
    function handler(changes, area) {
      if (area === "local" && changes[KEY]) {
        cb(SafeDark.normalizeSettings(changes[KEY].newValue));
      }
    }
    browser.storage.onChanged.addListener(handler);
    return () => browser.storage.onChanged.removeListener(handler);
  };
})();
