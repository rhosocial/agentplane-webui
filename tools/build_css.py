# tools/build_css.py

"""Regenerate ``src/rhosocial/webui/static/webui.css`` from its sources."""

from __future__ import annotations

from rhosocial.webui.bundle import CssBundle

if __name__ == "__main__":
    print(CssBundle.write())
