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


class FontRegistry:
    """The built-in font packs; ``sans`` is the system default."""

    DEFAULT = "sans"
    FONTS: tuple[FontPack, ...] = (
        FontPack(id="sans", label="Sans"),
        FontPack(id="serif", label="Serif"),
        FontPack(id="mono", label="Mono"),
        FontPack(id="display", label="Display"),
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
