# src/rhosocial/webui/assets.py

"""Where the shared stylesheets live inside the installed package.

Pure path arithmetic: no web framework, no template engine, no application
import. An application serves these files with whatever static mechanism it
already has.
"""

from __future__ import annotations

from pathlib import Path


class WebUIAssets:
    """Asset locations of the shared design system."""

    PACKAGE = "rhosocial.webui"

    @classmethod
    def root(cls) -> Path:
        """The package directory on disk."""
        return Path(__file__).resolve().parent

    @classmethod
    def static_directory(cls) -> Path:
        """The directory holding the stylesheets."""
        return cls.root() / "static"

    @classmethod
    def stylesheets(cls) -> tuple[Path, ...]:
        """The stylesheets in load order: tokens first, then base elements."""
        return (
            cls.static_directory() / "tokens.css",
            cls.static_directory() / "base.css",
        )

    @classmethod
    def stylesheet_names(cls) -> tuple[str, ...]:
        """The stylesheet file names, for a static mount."""
        return tuple(path.name for path in cls.stylesheets())

    @classmethod
    def themes_directory(cls) -> Path:
        """The directory holding one stylesheet per theme id."""
        return cls.static_directory() / "themes"

    @classmethod
    def fonts_directory(cls) -> Path:
        """The directory holding one stylesheet per font pack id."""
        return cls.static_directory() / "fonts"

    @classmethod
    def js_directory(cls) -> Path:
        """The directory holding the optional framework-free ES modules."""
        return cls.static_directory() / "js"

    @classmethod
    def bundle_stylesheet(cls) -> Path:
        """The generated bundle of every layered stylesheet."""
        return cls.static_directory() / "webui.css"

    @classmethod
    def component_css_directory(cls) -> Path:
        """The layered component sources (``<NN>-<layer>/<component>.css``)."""
        return cls.static_directory() / "css"

    @classmethod
    def javascript_modules(cls) -> tuple[Path, ...]:
        """Every shipped ES module, in file-name order."""
        return tuple(sorted(cls.js_directory().glob("*.js")))

    @classmethod
    def i18n_script(cls) -> Path:
        """The browser i18n module (catalogue loading, RTL, translation)."""
        return cls.js_directory() / "i18n.js"

    @classmethod
    def templates_directory(cls) -> Path:
        """The directory holding the optional Jinja templates."""
        return cls.root() / "templates"

    @classmethod
    def macros_directory(cls) -> Path:
        """The directory holding the reusable Jinja macros."""
        return cls.templates_directory() / "macros"

    @classmethod
    def ui_parts_template(cls) -> Path:
        """The macros rendering the assist UI parts."""
        return cls.macros_directory() / "ui_parts.html"

    @classmethod
    def theme_stylesheet(cls, name: str) -> Path:
        """The stylesheet of one theme id (``default`` ships built in)."""
        return cls.themes_directory() / f"{name}.css"

    @classmethod
    def font_stylesheet(cls, name: str) -> Path:
        """The stylesheet of one font pack id (``sans`` needs none)."""
        return cls.fonts_directory() / f"{name}.css"
