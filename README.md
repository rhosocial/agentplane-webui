# agentplane-webui

Shared design system for the RhoSocial web surfaces. Distribution
`rhosocial-webui`, import package `rhosocial.webui`.

## Scope

This package is the shared design system of the RhoSocial web surfaces:

- `tokens.css` -- colour, shape, spacing, type and elevation custom properties,
  with a `prefers-color-scheme: dark` override;
- `base.css` -- element styles (typography, links, form controls, tables, code,
  `.sr-only`, small utilities) built on those tokens;
- `webui.css` -- the generated bundle of tokens, elements and every layered
  component (`@layer tokens, elements, layouts, primitives, composites,
  patterns, marketing`);
- `css/` -- one component per file, grouped by layer (T2 primitives, T3
  composites, T4 patterns), plus the layout primitives (Stack, Cluster, Center,
  Sidebar, Switcher, Cover, Grid, Frame, H-Scroll);
- `themes/` and `fonts/` -- one stylesheet per registry id;
- `js/` -- framework-free ES modules for the interactive components
  (`WebUITabs`, `WebUIDisclosure`, `WebUIDialog`, `WebUITooltip`, `WebUIMenu`,
  `WebUICopy`, the agent-surface pieces below) and the browser i18n helper
  (`WebUII18n`).

Applications decide which pieces they serve; an isolated network is enough,
because nothing here loads from a CDN.

## Layout

```
src/rhosocial/webui/
├── assets.py          WebUIAssets: where the stylesheets and modules live
├── bundle.py          CssBundle: deterministic webui.css roll-up
├── registries.py      ThemeRegistry, FontRegistry: the shipped ids
├── preferences.py     WebUIPreferences: an application's allowed subset
└── static/
    ├── tokens.css     design tokens (light + dark)
    ├── base.css       element-level styles
    ├── webui.css      generated bundle (do not edit by hand)
    ├── css/           layered component sources, one component per file
    ├── themes/        one stylesheet per theme id (explicit schemes)
    ├── fonts/         one stylesheet per optional font pack
    └── js/            optional ES modules, no build step
```

Regenerate the bundle after editing a component:

```powershell
.\.venv3.14\Scripts\python.exe tools\build_css.py
```

`tests/test_bundle.py` fails when the committed bundle is stale.

## Themes, schemes, fonts and languages

Four orthogonal axes, decided by each application and validated by
`WebUIPreferences`:

| Axis | HTML | Registry |
|---|---|---|
| theme | `data-theme` | `ThemeRegistry` |
| colour scheme | `data-scheme` (`auto`, `light`, `dark`) | `ThemeRegistry.SCHEMES` |
| font pack | `data-font` | `FontRegistry` |
| language / direction | `lang`, `dir` | the application's own locale policy |

```python
from rhosocial.webui import WebUIPreferences

preferences = WebUIPreferences(fonts=("sans", "serif"))
resolved = preferences.resolve(scheme=cookie_scheme, font=cookie_font)
# Unknown cookie values fall back to the defaults; resolved.attributes() is
# {"data-theme": ..., "data-scheme": ..., "data-font": ...}
```

An application decides whether an axis is selectable at all and which values it
offers; a selector is only shown when there is more than one option. Cookie
values are registry ids, validated against that subset -- never a path.

Each theme declares the schemes it supports (a theme may be inherently dark)
and `resolve` never returns a scheme the chosen theme cannot render; each font
pack only sets `--font-*` variables.

A theme carries more than colour: it may also override the shape and display
tokens (`--radius-*`, `--border-width`, `--control-*`, `--badge-transform`,
`--heading-*`, `--font-display-*`). That is how a reference theme keeps its
square corners, pill buttons, uppercase headings or italic display type while
components stay unchanged. Font packs set the family stacks and the display
metrics (`--font-display-weight/tracking/leading`).

## Internationalization

The markup names text, it never contains it: a string is a key
(`data-i18n="tab.dashboard"`, `data-i18n-placeholder="chat.composer.placeholder"`)
and per-language catalogues map keys to messages. `WebUII18n` supports
`{name}` placeholders, `{count, plural, ...}` (via `Intl.PluralRules`) and
`{gender, select, ...}`, plus `Intl` number, date, currency, list and
relative-time formatting. Catalogues are one file per language and keep the
source catalogue's key order, so they can be merged later without conflicts.
`WebUIMessage` is the formatter behind both.

Components own their own strings: `WebUIPagination` declares
`pagination.status`, `pagination.previous` and friends, `WebUIToast` declares
`toast.close`, and every component that renders text accepts an `i18n`
instance instead of hardcoding a language.

## Agent surface

`WebUIAgentPolicy` is one typed value for the capabilities of an agent
surface: `mode` is `console` (the user drives the loop) or `query` (the loop is
sealed around a template), with `canEditPrompt`, `canSelectTools`,
`canSwitchModel` and `canUseSlashCommands`, plus an optional template
`{ id, name, version }` and data sources. `apply(root)` reflects it on
affordances marked `data-agent-affordance`.

Around a message, `WebUIProcessCard` (a collapsible thinking/tool/result card,
`boxed` by default or `plain` as a quiet transcript line, with a
running/ok/error status and a result preview), `WebUIMessageMetrics`
(first-token latency, output speed, tokens and cost), `WebUIMessageActions`
(copy, retry, feedback with an optional reason, share) and `WebUIFollowUps`
(candidate replies that fill the composer without sending) are separate
components.

A copilot transcript is a set of display pieces rather than one monolith:
`assist-thread` (role-typed messages and typed parts -- text, a collapsible
reasoning block, tool calls, tool results, changes, summaries and step
dividers), `assist-tool` (a state-badged tool call that stays collapsed, with
a single-line monospace preview that scrolls instead of wrapping),
`assist-change` (a label, added/removed counts and an optional
caller-supplied link), `assist-context` (a stacked context bar, the source
legend and a per-turn chart; `WebUIContextMeter` adds cross-highlighting as
progressive enhancement) and `assist-caption` (a fixed-height caption window
driven by `WebUICaption`). They hold no state and make no requests: an
application projects its typed data onto their data attributes.

`WebUIElicitation` renders MCP form and URL elicitations. A URL elicitation
shows only the URL and a label; its content is never read. A sealed run does
not render it inside its loop: `WebUIPendingElicitation` is the typed state
with two delivery paths (`deliveries()`) -- the MCP request to the caller
(`request()`) and the run view / observable web link. A headless run returns
`needsInput()`, and a decline or cancel ends it with a typed reason.

## Usage

```python
from fastapi.staticfiles import StaticFiles
from rhosocial.webui import WebUIAssets

app.mount(
    "/static/webui",
    StaticFiles(directory=WebUIAssets.static_directory()),
    name="webui",
)
# then link /static/webui/webui.css (or tokens.css + base.css + the
# component files you want), followed by the chosen theme and font files
```

No web framework is imported by this package; serving the files is the
application's business.

## Distribution

The same assets ship through two channels, so a consumer picks what fits:

| Channel | Package | Who uses it |
|---|---|---|
| Python | `rhosocial-webui` wheel (`rhosocial.webui`) | Python apps that serve the files themselves |
| npm | `rhosocial-webui` | Static sites and CDN consumers |

The npm package is the CDN path: no user has to prepare a CDN of their own.
**npm publication is pending the `rhosocial` npm organization**, so until it exists
consumers use the Python package (or a local path) and applications serve the files
themselves. Pin an exact version and load the same files from a public mirror once
it is published:

```
# China (npmmirror, mirrors the npm registry)
https://registry.npmmirror.com/rhosocial-webui/<version>/files/src/rhosocial/webui/static/tokens.css
https://registry.npmmirror.com/rhosocial-webui/<version>/files/src/rhosocial/webui/static/base.css

# Global
https://cdn.jsdelivr.net/npm/rhosocial-webui@<version>/src/rhosocial/webui/static/tokens.css
https://unpkg.com/rhosocial-webui@<version>/src/rhosocial/webui/static/tokens.css
```

Rules for CDN use:

- **Offline first.** Applications still ship the assets locally by default (the UI
  contract requires a page to render on an isolated network). A CDN is an
  opt-in deployment choice, never a requirement.
- **Pin the version.** The version is the cache key; a moving tag breaks
  reproducibility and makes a rollback impossible.
- **Add integrity.** Use a `integrity` hash (SRI) on the link and allowlist the
  chosen CDN origin in the page CSP.
- Publishing is a release step (tag -> CI publishes the wheel and the npm
  package); the repository stays the source of truth.

## Development

```powershell
py -3.14 -m venv .venv3.14
.\.venv3.14\Scripts\python.exe -m pip install -e ".[dev]" -i https://mirrors.aliyun.com/pypi/simple/
.\.venv3.14\Scripts\python.exe -m pytest tests -q
```

Static checks: `ruff check src tests`, `black --check src tests`,
`isort --check-only src tests`, `mypy src`.

## License

Apache-2.0
