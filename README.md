# agentplane-webui

Shared design system for the RhoSocial web surfaces. Distribution
`rhosocial-webui`, import package `rhosocial.webui`.

## Scope (deliberate)

This package ships **design tokens and element-level styles** only:

- `tokens.css` -- colour, shape, spacing and type custom properties, with a
  `prefers-color-scheme: dark` override;
- `base.css` -- element styles (typography, links, form controls, tables, code,
  `.sr-only`, small utilities) built on those tokens.

Shell components (topbar, cards, badges, pagination) and Jinja macros are **not**
here yet. The UI interaction contract is maintained in `python-user`'s
`UI_CONTRACT.md`, which specifies that the shared layer is extracted only after
two applications implement it, the block names stop changing and the deviations
are written down. Until then each application keeps its own components and this
package stays the stable, framework-free core they all can share.

## Layout

```
src/rhosocial/webui/
├── assets.py          WebUiAssets: where the stylesheets live
├── registries.py      ThemeRegistry, FontRegistry: the shipped ids
├── preferences.py     WebUiPreferences: an application's allowed subset
└── static/
    ├── tokens.css     design tokens (light + dark)
    ├── base.css       element-level styles
    ├── themes/        one stylesheet per theme id (explicit schemes)
    └── fonts/         one stylesheet per optional font pack
```

## Themes, schemes, fonts and languages

Four orthogonal axes, decided by each application and validated by
`WebUiPreferences`:

| Axis | HTML | Registry |
|---|---|---|
| theme | `data-theme` | `ThemeRegistry` |
| colour scheme | `data-scheme` (`auto`, `light`, `dark`) | `ThemeRegistry.SCHEMES` |
| font pack | `data-font` | `FontRegistry` |
| language / direction | `lang`, `dir` | the application's own locale policy |

```python
from rhosocial.webui import WebUiPreferences

preferences = WebUiPreferences(fonts=("sans", "serif"))
resolved = preferences.resolve(scheme=cookie_scheme, font=cookie_font)
# Unknown cookie values fall back to the defaults; resolved.attributes() is
# {"data-theme": ..., "data-scheme": ..., "data-font": ...}
```

An application decides whether an axis is selectable at all and which values it
offers; a selector is only shown when there is more than one option. Cookie
values are registry ids, validated against that subset -- never a path.

Each theme declares the schemes it supports (a theme may be inherently dark)
and each font pack only sets `--font-*` variables.

## Usage

```python
from pathlib import Path

from fastapi.staticfiles import StaticFiles
from rhosocial.webui import WebUiAssets

app.mount(
    "/static/webui",
    StaticFiles(directory=WebUiAssets.static_directory()),
    name="webui",
)
# then link /static/webui/tokens.css and /static/webui/base.css, in that order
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
