// SafeDark — theme definitions.
//
// Each theme is a palette used by the content script to rewrite page colors. The
// mode tells SafeDark whether the palette should behave like a dark theme or a
// light theme when it maps existing page backgrounds into theme surfaces.
(function () {
  const SafeDark = (globalThis.SafeDark ||= {});

  SafeDark.THEME_GROUPS = [
    { id: "dark", name: "Dark themes" },
    { id: "light", name: "Light themes" },
  ];

  SafeDark.THEMES = [
    {
      id: "dark",
      name: "Dark",
      mode: "dark",
      colors: {
        background: "#111418",
        surface: "#191e24",
        elevated: "#222832",
        control: "#252c36",
        text: "#e8edf2",
        muted: "#aeb8c4",
        link: "#7fb7ff",
        border: "#3b4654",
      },
    },
    {
      id: "darker",
      name: "Darker",
      mode: "dark",
      colors: {
        background: "#080a0d",
        surface: "#101419",
        elevated: "#191f27",
        control: "#202733",
        text: "#edf1f5",
        muted: "#b4bdc8",
        link: "#83bcff",
        border: "#333e4c",
      },
    },
    {
      id: "oled",
      name: "OLED Black",
      mode: "dark",
      colors: {
        background: "#000000",
        surface: "#080808",
        elevated: "#141414",
        control: "#1d1d1d",
        text: "#f2f2f2",
        muted: "#bdbdbd",
        link: "#78c7ff",
        border: "#303030",
      },
    },
    {
      id: "graphite",
      name: "Graphite",
      mode: "dark",
      colors: {
        background: "#101113",
        surface: "#1b1d20",
        elevated: "#25282c",
        control: "#2d3136",
        text: "#eceff1",
        muted: "#b8c0c7",
        link: "#9bc5ff",
        border: "#41474f",
      },
    },
    {
      id: "midnight",
      name: "Midnight Blue",
      mode: "dark",
      colors: {
        background: "#0b1020",
        surface: "#111a2b",
        elevated: "#1a263a",
        control: "#20304a",
        text: "#e6eefb",
        muted: "#aebbd0",
        link: "#8ec8ff",
        border: "#344762",
      },
    },
    {
      id: "blue",
      name: "Cool Blue",
      mode: "dark",
      colors: {
        background: "#0d1520",
        surface: "#132131",
        elevated: "#1d2d41",
        control: "#24384f",
        text: "#e5f0fb",
        muted: "#acc0d3",
        link: "#8fd3ff",
        border: "#38516a",
      },
    },
    {
      id: "nord",
      name: "Nord",
      mode: "dark",
      colors: {
        background: "#111827",
        surface: "#172033",
        elevated: "#202b40",
        control: "#29364d",
        text: "#e8eef7",
        muted: "#b6c2d4",
        link: "#8fbcff",
        border: "#3d4c66",
      },
    },
    {
      id: "forest",
      name: "Forest",
      mode: "dark",
      colors: {
        background: "#0d1712",
        surface: "#14241b",
        elevated: "#1d3025",
        control: "#253c2e",
        text: "#e6f2e9",
        muted: "#afc4b6",
        link: "#8ee6ae",
        border: "#3a5946",
      },
    },
    {
      id: "teal",
      name: "Deep Teal",
      mode: "dark",
      colors: {
        background: "#071817",
        surface: "#102524",
        elevated: "#193331",
        control: "#21403e",
        text: "#e4f4f1",
        muted: "#acc8c3",
        link: "#7ee8dc",
        border: "#365c58",
      },
    },
    {
      id: "aubergine",
      name: "Aubergine",
      mode: "dark",
      colors: {
        background: "#170f1d",
        surface: "#24172d",
        elevated: "#30203c",
        control: "#3c2949",
        text: "#f0e8f6",
        muted: "#c7b3d3",
        link: "#d6a8ff",
        border: "#563e66",
      },
    },
    {
      id: "rose",
      name: "Dark Rose",
      mode: "dark",
      colors: {
        background: "#1b1015",
        surface: "#291922",
        elevated: "#35212c",
        control: "#422a37",
        text: "#f5e8ee",
        muted: "#d0b4c0",
        link: "#ff9ec1",
        border: "#604051",
      },
    },
    {
      id: "ember",
      name: "Ember",
      mode: "dark",
      colors: {
        background: "#17100c",
        surface: "#241812",
        elevated: "#302119",
        control: "#3c2b22",
        text: "#f3e8df",
        muted: "#c8b5a8",
        link: "#ffb36e",
        border: "#5a4335",
      },
    },
    {
      id: "sepia",
      name: "Dark Sepia",
      mode: "dark",
      colors: {
        background: "#18130f",
        surface: "#241c16",
        elevated: "#30261d",
        control: "#382c22",
        text: "#f0e5d5",
        muted: "#c7b7a2",
        link: "#ffbf7d",
        border: "#554333",
      },
    },
    {
      id: "coffee",
      name: "Coffee",
      mode: "dark",
      colors: {
        background: "#120f0d",
        surface: "#201915",
        elevated: "#2b211b",
        control: "#352a22",
        text: "#eee4d9",
        muted: "#c2b1a3",
        link: "#d9b37f",
        border: "#514236",
      },
    },
    {
      id: "grayscale",
      name: "Grayscale",
      mode: "dark",
      colors: {
        background: "#111111",
        surface: "#1b1b1b",
        elevated: "#262626",
        control: "#303030",
        text: "#eeeeee",
        muted: "#b7b7b7",
        link: "#d9d9d9",
        border: "#4a4a4a",
      },
    },
    {
      id: "highcontrast",
      name: "High Contrast",
      mode: "dark",
      colors: {
        background: "#000000",
        surface: "#111111",
        elevated: "#1d1d1d",
        control: "#242424",
        text: "#ffffff",
        muted: "#d6d6d6",
        link: "#71c7ff",
        border: "#767676",
      },
    },
    {
      id: "parchment",
      name: "Parchment",
      mode: "light",
      colors: {
        background: "#f4ecd8",
        surface: "#efe3c8",
        elevated: "#e8d7b7",
        control: "#e3d2b2",
        text: "#2f2418",
        muted: "#665744",
        link: "#7b4d16",
        border: "#c9b58f",
      },
    },
    {
      id: "beige",
      name: "Soft Beige",
      mode: "light",
      colors: {
        background: "#f2eadf",
        surface: "#e9ddce",
        elevated: "#dfd0be",
        control: "#d9c8b4",
        text: "#2e2924",
        muted: "#655b50",
        link: "#77563a",
        border: "#c4b29f",
      },
    },
    {
      id: "linen",
      name: "Linen",
      mode: "light",
      colors: {
        background: "#f7f0e6",
        surface: "#eee3d6",
        elevated: "#e4d6c7",
        control: "#decebc",
        text: "#302820",
        muted: "#6b5d4d",
        link: "#8a5933",
        border: "#cab8a4",
      },
    },
    {
      id: "sand",
      name: "Warm Sand",
      mode: "light",
      colors: {
        background: "#f0e4c9",
        surface: "#e7d7b8",
        elevated: "#ddc9a6",
        control: "#d5bf99",
        text: "#312817",
        muted: "#6c5b3c",
        link: "#805a12",
        border: "#c2aa7d",
      },
    },
    {
      id: "paper",
      name: "Clean Paper",
      mode: "light",
      colors: {
        background: "#f6f7f4",
        surface: "#ecefeb",
        elevated: "#e1e5df",
        control: "#dbe0d8",
        text: "#202522",
        muted: "#59635c",
        link: "#346d5b",
        border: "#c1cac2",
      },
    },
    {
      id: "mintpaper",
      name: "Mint Paper",
      mode: "light",
      colors: {
        background: "#edf5ed",
        surface: "#e1ece1",
        elevated: "#d5e2d6",
        control: "#cddbcc",
        text: "#1f2b22",
        muted: "#526155",
        link: "#2d7a5c",
        border: "#b8cbb9",
      },
    },
    {
      id: "skywash",
      name: "Sky Wash",
      mode: "light",
      colors: {
        background: "#eef5fb",
        surface: "#e1ebf3",
        elevated: "#d5e1ec",
        control: "#ccd9e5",
        text: "#1f2933",
        muted: "#536273",
        link: "#2b6f9f",
        border: "#b7c7d6",
      },
    },
    {
      id: "rosepaper",
      name: "Rose Paper",
      mode: "light",
      colors: {
        background: "#f8eef1",
        surface: "#eedfe4",
        elevated: "#e5d1d8",
        control: "#ddc8d0",
        text: "#30242a",
        muted: "#6c5962",
        link: "#9a4f6d",
        border: "#ccb4be",
      },
    },
    {
      id: "buttercream",
      name: "Buttercream",
      mode: "light",
      colors: {
        background: "#f8f1d7",
        surface: "#efe5c3",
        elevated: "#e5d8ae",
        control: "#ddce9f",
        text: "#302812",
        muted: "#675d3f",
        link: "#816315",
        border: "#c8b77f",
      },
    },
    {
      id: "lightgray",
      name: "Light Gray",
      mode: "light",
      colors: {
        background: "#f1f2f3",
        surface: "#e5e7e9",
        elevated: "#dadde0",
        control: "#d2d6da",
        text: "#202326",
        muted: "#5c636b",
        link: "#496f9f",
        border: "#c1c6cb",
      },
    },
    {
      id: "lightcontrast",
      name: "Light Contrast",
      mode: "light",
      colors: {
        background: "#ffffff",
        surface: "#f0f0f0",
        elevated: "#e5e5e5",
        control: "#dedede",
        text: "#000000",
        muted: "#3f3f3f",
        link: "#004d99",
        border: "#9a9a9a",
      },
    },
  ];

  const COLOR_KEYS = [
    "background",
    "surface",
    "elevated",
    "control",
    "text",
    "muted",
    "link",
    "border",
  ];

  function cleanId(value) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
  }

  function cleanColor(value) {
    const v = String(value || "").trim();
    return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : "";
  }

  function sanitizeTheme(raw) {
    if (!raw || typeof raw !== "object") return null;
    const id = cleanId(raw.id);
    const name = String(raw.name || id || "").trim().slice(0, 80);
    const mode = raw.mode === "light" ? "light" : "dark";
    const colors = {};

    for (const key of COLOR_KEYS) {
      const color = cleanColor(raw.colors && raw.colors[key]);
      if (!color) return null;
      colors[key] = color;
    }

    if (!id || !name) return null;
    return { id, name, mode, colors, custom: Boolean(raw.custom) };
  }

  SafeDark.normalizeCustomThemes = function (themes) {
    const out = [];
    const seen = new Set(SafeDark.THEMES.map((t) => t.id));
    if (!Array.isArray(themes)) return out;
    for (const raw of themes) {
      const theme = sanitizeTheme(Object.assign({}, raw, { custom: true }));
      if (!theme || seen.has(theme.id)) continue;
      seen.add(theme.id);
      out.push(theme);
    }
    return out;
  };

  SafeDark.getAvailableThemes = function (settings) {
    const customThemes =
      settings && Array.isArray(settings.customThemes)
        ? SafeDark.normalizeCustomThemes(settings.customThemes)
        : [];
    return SafeDark.THEMES.concat(customThemes);
  };

  SafeDark.getTheme = function (id, settings) {
    return SafeDark.getAvailableThemes(settings).find((t) => t.id === id) || SafeDark.THEMES[0];
  };

  SafeDark.themeExists = function (id, settings) {
    return SafeDark.getAvailableThemes(settings).some((t) => t.id === id);
  };

  SafeDark.getThemeMode = function (settings) {
    const s = SafeDark.normalizeSettings(settings);
    return SafeDark.getTheme(s.theme, s).mode || "dark";
  };
})();
