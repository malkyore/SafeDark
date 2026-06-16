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
    openOptions: $("openOptions"),
  };

  let currentHost = null;
  let lastSettings = NS.DEFAULTS;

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
