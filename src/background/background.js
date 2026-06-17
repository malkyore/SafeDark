// SafeDark — background controller.
//
// Responsibilities:
//   * Register the content script on every site EXCEPT the blocklist, but only while
//     the extension is globally active (master on + inside any schedule window). This
//     means excepted sites are never touched, and pages get styled at first paint.
//   * Re-sync when settings change and when a schedule boundary is crossed.
//   * Push theming into already-open tabs when the user turns it on (those tabs may
//     have loaded while it was off and so have no content script yet).
//   * Toggle on/off via the keyboard command.
//
// No network access, no remote code — this only registers/injects local files.
const SafeDark = globalThis.SafeDark;

const SCRIPT_ID = "safedark";
const SCHEDULE_ALARM = "safedark-schedule";
const CONTENT_FILES = [
  "src/common/logic.js",
  "src/common/themes.js",
  "src/common/build-css.js",
  "src/common/settings.js",
  "src/content/apply-theme.js",
];

// --- Content-script registration (controls future page loads) ----------------
async function getRegistered() {
  try {
    const all = await browser.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
    return all.find((s) => s.id === SCRIPT_ID) || null;
  } catch (e) {
    return null;
  }
}

async function syncRegistration(settings) {
  const active = SafeDark.isGloballyActive(settings, new Date());
  const existing = await getRegistered();

  if (!active) {
    if (existing) {
      await browser.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] }).catch(() => {});
    }
    return;
  }

  const spec = {
    id: SCRIPT_ID,
    matches: ["<all_urls>"],
    excludeMatches: SafeDark.blocklistToExcludeMatches(settings.blocklist),
    js: CONTENT_FILES,
    runAt: "document_start",
    allFrames: true,
    persistAcrossSessions: true,
  };

  try {
    if (existing) {
      await browser.scripting.updateContentScripts([spec]);
    } else {
      await browser.scripting.registerContentScripts([spec]);
    }
  } catch (e) {
    // If update/register race, fall back to a clean re-register.
    await browser.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] }).catch(() => {});
    await browser.scripting.registerContentScripts([spec]).catch(() => {});
  }
}

// --- Live injection into already-open tabs -----------------------------------
async function injectIntoOpenTabs(settings) {
  let tabs;
  try {
    tabs = await browser.tabs.query({});
  } catch (e) {
    return;
  }
  for (const tab of tabs) {
    const url = tab.url || "";
    if (!/^https?:\/\//i.test(url)) continue; // only normal web pages
    let host;
    try {
      host = new URL(url).hostname;
    } catch (e) {
      continue;
    }
    if (SafeDark.hostMatchesBlocklist(host, settings.blocklist)) continue;
    browser.scripting
      .executeScript({ target: { tabId: tab.id, allFrames: true }, files: CONTENT_FILES })
      .catch(() => {}); // restricted pages / no host permission → ignore
  }
}

// --- Schedule -----------------------------------------------------------------
async function syncScheduleAlarm(settings) {
  await browser.alarms.clear(SCHEDULE_ALARM).catch(() => {});
  if (settings.schedule && settings.schedule.enabled) {
    // A cheap once-per-minute check flips the state at the window boundaries; we do
    // not need exact boundary math and it survives clock changes/sleep.
    browser.alarms.create(SCHEDULE_ALARM, { periodInMinutes: 1 });
  }
}

let lastGloballyActive = null;
async function onScheduleTick() {
  const settings = await SafeDark.getSettings();
  const active = SafeDark.isGloballyActive(settings, new Date());
  if (active === lastGloballyActive) return; // no boundary crossed
  lastGloballyActive = active;
  await syncRegistration(settings);
  // Poke open content scripts so they add/remove their style without a reload.
  await browser.storage.local.set({ _tick: Date.now() }).catch(() => {});
  if (active) await injectIntoOpenTabs(settings);
}

// --- Reconcile everything from current settings ------------------------------
async function reconcile(settings) {
  settings = settings || (await SafeDark.getSettings());
  lastGloballyActive = SafeDark.isGloballyActive(settings, new Date());
  await syncRegistration(settings);
  await syncScheduleAlarm(settings);
  if (lastGloballyActive) await injectIntoOpenTabs(settings);
}

// --- Wiring -------------------------------------------------------------------
browser.runtime.onInstalled.addListener(async () => {
  // Seed defaults so the options/popup show real values immediately.
  const existing = await browser.storage.local.get(SafeDark.SETTINGS_KEY);
  if (!existing[SafeDark.SETTINGS_KEY]) {
    await browser.storage.local.set({ [SafeDark.SETTINGS_KEY]: SafeDark.DEFAULTS });
  }
  // Force a clean re-registration on install/update/reload. A persisted
  // (persistAcrossSessions) content script can otherwise keep serving the
  // PREVIOUS code on fresh page loads even after the add-on's files change, so
  // an "updated" extension would still theme refreshes with stale logic.
  await browser.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] }).catch(() => {});
  await reconcile();
});

browser.runtime.onStartup.addListener(() => reconcile());

browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[SafeDark.SETTINGS_KEY]) {
    reconcile(SafeDark.normalizeSettings(changes[SafeDark.SETTINGS_KEY].newValue));
  }
});

browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SCHEDULE_ALARM) onScheduleTick();
});

browser.commands.onCommand.addListener(async (command) => {
  if (command === "toggle-dark-mode") {
    const settings = await SafeDark.getSettings();
    await SafeDark.saveSettings({ enabled: !settings.enabled });
    // storage.onChanged → reconcile() handles the rest.
  }
});

// In case the event page was woken without onStartup/onInstalled firing.
reconcile();
