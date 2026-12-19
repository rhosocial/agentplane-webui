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
└── static/
    ├── tokens.css     design tokens (light + dark)
    └── base.css       element-level styles
```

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
