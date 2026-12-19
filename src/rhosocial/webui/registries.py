# src/rhosocial/webui/registries.py

"""The themes, colour schemes and font packs the design system ships.

A registry is data: an id, a label and the capabilities of the entry. The
stylesheets on disk are named after the ids, and a test keeps the two in sync.
Applications choose a subset of each registry; nothing here decides for them.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

#: The colour scheme axis: ``auto`` follows the operating system.
Scheme = Literal["auto", "light", "dark"]


class Theme(BaseModel):
    """One visual identity, with the colour schemes it can render."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(min_length=1, max_length=64, pattern=r"^[a-z][a-z0-9-]*$")
    label: str = Field(min_length=1, max_length=100)
    schemes: tuple[Scheme, ...] = ("light", "dark")
    #: The font pack the theme pairs with, if it has a preference.
    default_font: str | None = None

    def supports(self, scheme: str) -> bool:
        return scheme == "auto" or scheme in self.schemes


class FontPack(BaseModel):
    """One optional typography pack; its stylesheet only sets font variables."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(min_length=1, max_length=64, pattern=r"^[a-z][a-z0-9-]*$")
    label: str = Field(min_length=1, max_length=100)


class ThemeRegistry:
    """The built-in themes; an application may add its own files."""

    SCHEMES: tuple[Scheme, ...] = ("auto", "light", "dark")
    THEMES: tuple[Theme, ...] = (
        Theme(id="default", label="Default", schemes=("light", "dark")),
        Theme(id="terminal", label="Terminal", schemes=("dark",), default_font="mono"),
        Theme(id="synthwave", label="Synthwave", schemes=("dark",)),
        Theme(id="paper", label="Paper", schemes=("light",), default_font="serif"),
        Theme(id="nord", label="Nord", schemes=("dark",)),
        Theme(id="solarized", label="Solarized", schemes=("light", "dark")),
        Theme(id="dracula", label="Dracula", schemes=("dark",)),
        Theme(id="gruvbox", label="Gruvbox", schemes=("light", "dark")),
        Theme(id="rose-pine", label="Rosé Pine", schemes=("light", "dark")),
        Theme(id="tokyo-night", label="Tokyo Night", schemes=("dark",)),
        Theme(id="catppuccin", label="Catppuccin", schemes=("light", "dark")),
        Theme(id="monokai", label="Monokai", schemes=("dark",)),
        Theme(id="github", label="GitHub", schemes=("light", "dark")),
        Theme(id="high-contrast", label="High contrast", schemes=("light", "dark")),
    )

    @classmethod
    def ids(cls) -> tuple[str, ...]:
        return tuple(theme.id for theme in cls.THEMES)

    @classmethod
    def get(cls, theme_id: str) -> Theme | None:
        for theme in cls.THEMES:
            if theme.id == theme_id:
                return theme
        return None

    @classmethod
    def schemes_for(cls, theme_id: str) -> tuple[Scheme, ...]:
        """The colour schemes a theme can render, ``auto`` included."""
        theme = cls.get(theme_id)
        if theme is None:
            return ()
        return ("auto", *theme.schemes)


class FontRegistry:
    """The built-in font packs; ``sans`` is the system default."""

    DEFAULT = "sans"
    FONTS: tuple[FontPack, ...] = (
        FontPack(id="sans", label="Sans"),
        FontPack(id="serif", label="Serif"),
        FontPack(id="mono", label="Mono"),
        FontPack(id="display", label="Display"),
        FontPack(id="humanist", label="Humanist"),
        FontPack(id="geometric", label="Geometric"),
        FontPack(id="rounded", label="Rounded"),
        FontPack(id="slab", label="Slab"),
        FontPack(id="condensed", label="Condensed"),
        FontPack(id="handwriting", label="Handwriting"),
    )

    @classmethod
    def ids(cls) -> tuple[str, ...]:
        return tuple(font.id for font in cls.FONTS)

    @classmethod
    def get(cls, font_id: str) -> FontPack | None:
        for font in cls.FONTS:
            if font.id == font_id:
                return font
        return None
