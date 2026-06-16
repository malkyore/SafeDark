// SafeDark — options page: schedule + blocklist management.
(function () {
  const NS = globalThis.SafeDark;
  const $ = (id) => document.getElementById(id);

  const els = {
    schedEnabled: $("schedEnabled"),
    schedFrom: $("schedFrom"),
    schedTo: $("schedTo"),
    schedSaved: $("schedSaved"),
    blockInput: $("blockInput"),
    blockAdd: $("blockAdd"),
    blockList: $("blockList"),
    blockSaved: $("blockSaved"),
  };

  function flash(el) {
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 900);
  }

  function renderSchedule(s) {
    els.schedEnabled.checked = s.schedule.enabled;
    els.schedFrom.value = s.schedule.from;
    els.schedTo.value = s.schedule.to;
  }

  function renderBlocklist(s) {
    els.blockList.textContent = "";
    if (!s.blocklist.length) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = "No excepted sites.";
      els.blockList.appendChild(li);
      return;
    }
    for (const host of s.blocklist) {
      const li = document.createElement("li");
      const span = document.createElement("span");
      span.textContent = host;
      const btn = document.createElement("button");
      btn.className = "remove";
      btn.type = "button";
      btn.textContent = "Remove";
      btn.addEventListener("click", () => removeHost(host));
      li.append(span, btn);
      els.blockList.appendChild(li);
    }
  }

  async function saveSchedule() {
    const s = await NS.getSettings();
    await NS.saveSettings({
      schedule: {
        enabled: els.schedEnabled.checked,
        from: els.schedFrom.value || s.schedule.from,
        to: els.schedTo.value || s.schedule.to,
      },
    });
    flash(els.schedSaved);
  }

  async function addHost() {
    const raw = NS.normHost(els.blockInput.value);
    if (!raw) return;
    const s = await NS.getSettings();
    if (!s.blocklist.some((e) => NS.normHost(e) === raw)) {
      await NS.saveSettings({ blocklist: s.blocklist.concat(raw) });
      flash(els.blockSaved);
    }
    els.blockInput.value = "";
  }

  async function removeHost(host) {
    const s = await NS.getSettings();
    await NS.saveSettings({ blocklist: s.blocklist.filter((e) => e !== host) });
    flash(els.blockSaved);
  }

  els.schedEnabled.addEventListener("change", saveSchedule);
  els.schedFrom.addEventListener("change", saveSchedule);
  els.schedTo.addEventListener("change", saveSchedule);
  els.blockAdd.addEventListener("click", addHost);
  els.blockInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") addHost();
  });

  NS.onSettingsChanged((s) => {
    renderSchedule(s);
    renderBlocklist(s);
  });

  (async () => {
    const s = await NS.getSettings();
    renderSchedule(s);
    renderBlocklist(s);
  })();
})();
