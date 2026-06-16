# SafeDark Theme Authoring

SafeDark themes are local JSON objects. They never need remote code, remote CSS, or
network access.

## Minimal Theme

Import a file shaped like this from the popup:

```json
{
  "safeDarkThemesVersion": 1,
  "customThemes": [
    {
      "id": "moss-paper",
      "name": "Moss Paper",
      "mode": "light",
      "colors": {
        "background": "#edf3e7",
        "surface": "#e1ead8",
        "elevated": "#d4dfc9",
        "control": "#cbd9bf",
        "text": "#20291d",
        "muted": "#5d6a55",
        "link": "#3d7b54",
        "border": "#b7c8aa"
      }
    }
  ]
}
```

You can also import a plain array of theme objects:

```json
[
  {
    "id": "night-plum",
    "name": "Night Plum",
    "mode": "dark",
    "colors": {
      "background": "#120d18",
      "surface": "#1f1628",
      "elevated": "#2b2036",
      "control": "#382946",
      "text": "#f1e9f7",
      "muted": "#c7b5d5",
      "link": "#d9a7ff",
      "border": "#574267"
    }
  }
]
```

## Fields

- `id`: Lowercase letters, numbers, hyphens, or underscores. SafeDark cleans invalid
  characters during import.
- `name`: The label shown in the popup.
- `mode`: `dark` or `light`. This controls native form color-scheme and how existing
  page backgrounds are mapped into your palette.
- `colors.background`: Page background.
- `colors.surface`: Large sections, cards, panels.
- `colors.elevated`: Raised/secondary surfaces.
- `colors.control`: Inputs, buttons, search bars.
- `colors.text`: Normal text.
- `colors.muted`: Placeholder and secondary text.
- `colors.link`: Links, selection, focus/accent color unless the user chooses a
  separate accent color.
- `colors.border`: Borders and dividers.

Every color must be a six-digit hex value such as `#7fb7ff`.

## Import And Export

- **Export** writes your custom themes, favorites, and current accent color to a local
  JSON file.
- **Import** merges themes by `id`. Built-in theme ids cannot be replaced by imported
  themes.
- Favorites may include custom theme ids.

## Local Site CSS Fixups

The popup's Site CSS box stores a small CSS snippet for the current hostname only.
SafeDark strips `@import` and `url(...)` from fixups before injection so a local fixup
cannot fetch remote CSS or images.

Use fixups sparingly for stubborn sites:

```css
.some-site-header {
  background: var(--safedark-surface) !important;
}
```

SafeDark exposes these variables to fixups:

- `--safedark-page-bg`
- `--safedark-surface`
- `--safedark-elevated`
- `--safedark-control`
- `--safedark-text`
- `--safedark-muted`
- `--safedark-link`
- `--safedark-border`
