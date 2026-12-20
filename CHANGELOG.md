# Changelog

## 1.0.0.dev1

### Added

- Layered component sources under `static/css/` (T2 primitives, T3
  composites, T4 patterns, layout primitives, marketing) and the generated
  `webui.css` bundle, built deterministically by `CssBundle`
  (`python tools/build_css.py`).
- Layout primitives: Stack, Cluster, Center, Sidebar, Switcher, Cover, Grid,
  Frame and the keyboard-focusable H-Scroll.
- Components: button, icon button, badge, alert, avatar, spinner, skeleton,
  chip, kbd, progress, card, stat, form field, table, pagination, breadcrumb,
  tabs, empty state, tooltip, dialog, menu, disclosure, toast, code block,
  Tessera chat and artifact patterns.
- Framework-free ES modules: `WebUITabs`, `WebUIDisclosure`, `WebUIDialog`,
  `WebUITooltip`, `WebUIMenu`, `WebUICopy`, `WebUIToast`, `WebUIPagination`,
  `WebUIShortcut` and `WebUII18n` with `WebUIMessage` (placeholders, plural and
  select forms, `Intl` number/date/relative-time/list formatting and
  pseudo-localization). Text is keyed, never stored as source strings in the
  markup.
- Ten more themes (Nord, Solarized, Dracula, Gruvbox, Rosé Pine, Tokyo Night,
  Catppuccin, Monokai, GitHub, high contrast) and six more font packs
  (humanist, geometric, rounded, slab, condensed, handwriting).
- 24 further themes and 21 font packs ported from the reference site, with
  their shape and display-type decisions: radius, border width, control
  padding and weight, badge and tab shape, heading style/case and display
  metrics are tokens (`--radius-*`, `--control-*`, `--heading-*`,
  `--font-display-*`), not hardcoded per component.
- `ThemeRegistry.schemes_for` and scheme fallback in `WebUIPreferences.resolve`,
  so a dark-only theme never resolves to light.
- Tests for bundle freshness, theme contrast (WCAG), gallery markup
  accessibility and framework-free JavaScript.

### Changed

- The demo gallery consumes `webui.css`; its own stylesheet keeps only the
  demo shell.
- `WebUIAssets` exposes the bundle, the component source directory and every
  JavaScript module.
