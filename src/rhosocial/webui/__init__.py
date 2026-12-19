# src/rhosocial/webui/__init__.py

"""Shared design tokens and base element styles for RhoSocial web surfaces.

This package is deliberately small: design tokens and element-level styles only.
Shell components and Jinja macros stay in each application until the UI
contract's extraction criteria are met (see ``python-user/UI_CONTRACT.md``).
Importing this package pulls in no web framework.
"""

from __future__ import annotations

from .assets import WebUiAssets

__all__ = ["WebUiAssets"]
