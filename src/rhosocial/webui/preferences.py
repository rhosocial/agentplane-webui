# src/rhosocial/webui/preferences.py

"""The per-application configuration of the orthogonal presentation axes.

An application decides which themes, colour schemes and font packs a user may
choose, and which one is the default. User input (a cookie) is only ever a
registry id: it is validated against that application's subset, never used to
build a path, and an unknown value falls back to the default.
"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, model_validator

from .registries import FontRegistry, Scheme, ThemeRegistry


class ResolvedPreferences(BaseModel):
    """The effective values after validation, plus what the UI should show."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    theme: str
    scheme: Scheme
    font: str
    show_theme: bool = False
    show_scheme: bool = False
    show_font: bool = False

    def attributes(self) -> dict[str, str]:
        """The ``data-*`` attributes for the document element."""
        return {
            "data-theme": self.theme,
            "data-scheme": self.scheme,
            "data-font": self.font,
        }


class WebUIPreferences(BaseModel):
    """One application's allowed subset of each presentation axis."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    themes: tuple[str, ...] = ("default",)
    default_theme: str = "default"
    schemes: tuple[Scheme, ...] = ("auto", "light", "dark")
    default_scheme: Scheme = "auto"
    fonts: tuple[str, ...] = (FontRegistry.DEFAULT,)
    default_font: str = FontRegistry.DEFAULT
    selectable_theme: bool = True
    selectable_scheme: bool = True
    selectable_font: bool = True

    @model_validator(mode="after")
    def validate_subsets(self) -> WebUIPreferences:
        known_themes = set(ThemeRegistry.ids())
        unknown = [theme for theme in self.themes if theme not in known_themes]
        if unknown:
            raise ValueError(f"unknown themes: {unknown}")
        if self.default_theme not in self.themes:
            raise ValueError("default_theme must be one of themes")
        if self.default_scheme not in self.schemes:
            raise ValueError("default_scheme must be one of schemes")
        known_fonts = set(FontRegistry.ids())
        unknown_fonts = [font for font in self.fonts if font not in known_fonts]
        if unknown_fonts:
            raise ValueError(f"unknown fonts: {unknown_fonts}")
        if self.default_font not in self.fonts:
            raise ValueError("default_font must be one of fonts")
        if len(set(self.themes)) != len(self.themes):
            raise ValueError("themes must not contain duplicates")
        if len(set(self.schemes)) != len(self.schemes):
            raise ValueError("schemes must not contain duplicates")
        if len(set(self.fonts)) != len(self.fonts):
            raise ValueError("fonts must not contain duplicates")
        return self

    @classmethod
    def defaults(cls) -> WebUIPreferences:
        """Every built-in theme and font, following the operating system."""
        return cls(
            themes=ThemeRegistry.ids(),
            schemes=ThemeRegistry.SCHEMES,
            fonts=FontRegistry.ids(),
        )

    def resolve(
        self,
        *,
        theme: str | None = None,
        scheme: str | None = None,
        font: str | None = None,
    ) -> ResolvedPreferences:
        """Validate requested values and fall back to the defaults."""
        chosen_theme = theme if theme in self.themes else self.default_theme
        chosen_scheme: Scheme = scheme if scheme in self.schemes else self.default_scheme
        selected = ThemeRegistry.get(chosen_theme)
        if selected is not None and not selected.supports(chosen_scheme):
            # A dark-only theme never gets light: fall back to auto when the
            # application offers it, else to the first scheme both allow.
            if "auto" in self.schemes:
                chosen_scheme = "auto"
            else:
                chosen_scheme = next(
                    (item for item in selected.schemes if item in self.schemes),
                    self.default_scheme,
                )
        chosen_font = font if font in self.fonts else self.default_font
        return ResolvedPreferences(
            theme=chosen_theme,
            scheme=chosen_scheme,
            font=chosen_font,
            show_theme=self.selectable_theme and len(self.themes) > 1,
            show_scheme=self.selectable_scheme and len(self.schemes) > 1,
            show_font=self.selectable_font and len(self.fonts) > 1,
        )

    def stylesheets(self) -> tuple[str, ...]:
        """The optional theme and font stylesheets this configuration needs."""
        names: list[str] = []
        if len(self.schemes) > 1 or self.schemes != ("auto",):
            names.append(f"themes/{self.default_theme}.css")
        for font in self.fonts:
            if font != FontRegistry.DEFAULT:
                names.append(f"fonts/{font}.css")
        return tuple(names)
