# agentplane-webui -- Agent Guide

Independent private project: the shared design system of the RhoSocial web
surfaces. Distribution `rhosocial-webui`, import package `rhosocial.webui`.

- Knowledge base: `.claude/rules/`, `.claude/commands/`, `.claude/skills/`,
  `.claude/plan/` (plan is local-only, ignored by git).
- The interaction contract lives in `python-user/UI_CONTRACT.md`. Do not move
  shell components or Jinja macros here before its extraction criteria are met;
  tokens and element styles are the stable core we share today.

## Boundaries

- No application, web framework, authentication library or template engine is
  imported by this package. Assets are located with `WebUIAssets` and served by
  the consuming application.
- Style rules use logical properties (`margin-inline-start`, `border-block-end`)
  so right-to-left languages mirror without overrides.
- Every colour, radius and spacing value used by a shared style comes from a
  token in `tokens.css`; no hardcoded palette in `base.css`.
- The package must render on an isolated network: no CDN, no external fonts.

## Code style

- Path comment first line; line width 100; LF; `from __future__ import annotations`;
  Python 3.10-compatible typing.
- Fully object-oriented: no module-level free functions, no global mutable state.
- Typed I/O at the boundary; the assets API returns `pathlib.Path` values.
- Tooling lives in `.venv3.14`: `ruff` (lint only), `black`, `isort`,
  `mypy --strict` on `src`.

## Commands

```powershell
.\.venv3.14\Scripts\python.exe -m pytest tests -q
.\.venv3.14\Scripts\ruff.exe check src tests
.\.venv3.14\Scripts\black.exe --check src tests
.\.venv3.14\Scripts\isort.exe --check-only src tests
.\.venv3.14\Scripts\mypy.exe src
```
