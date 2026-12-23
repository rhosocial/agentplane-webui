# tests/test_registries.py

"""Registries, preferences and the stylesheet files they name."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from rhosocial.webui import (
    FontRegistry,
    ThemeRegistry,
    WebUIAssets,
    WebUIPreferences,
)

REQUIRED_COLOR_TOKENS = (
    "--bg",
    "--surface",
    "--border",
    "--text",
    "--muted",
    "--accent",
    "--danger",
    "--ok",
    "--warn",
)
PACKAGE_ROOT = Path(__file__).resolve().parents[1] / "src" / "rhosocial" / "webui"


def test_registry_ids_are_unique_and_resolvable() -> None:
    for registry in (ThemeRegistry, FontRegistry):
        ids = registry.ids()
        assert len(ids) == len(set(ids))
        assert registry.get(ids[0]) is not None
        assert registry.get("missing") is None


def test_theme_supports_schemes() -> None:
    theme = ThemeRegistry.get("default")
    assert theme is not None
    assert theme.supports("auto")
    assert theme.supports("light")
    assert theme.supports("dark")


def test_schemes_follow_the_theme() -> None:
    assert ThemeRegistry.schemes_for("default") == ("auto", "light", "dark")
    assert ThemeRegistry.schemes_for("terminal") == ("auto", "dark")
    assert ThemeRegistry.schemes_for("paper") == ("auto", "light")
    assert ThemeRegistry.schemes_for("missing") == ()


def test_a_dark_only_theme_never_resolves_to_light() -> None:
    preferences = WebUIPreferences(themes=("terminal",), default_theme="terminal")
    assert preferences.resolve(scheme="light").scheme == "auto"


def test_preferences_defaults() -> None:
    preferences = WebUIPreferences.defaults()
    assert preferences.themes == ThemeRegistry.ids()
    assert preferences.fonts == FontRegistry.ids()
    assert preferences.default_scheme == "auto"
    resolved = preferences.resolve()
    assert resolved.attributes() == {
        "data-theme": "default",
        "data-scheme": "auto",
        "data-font": "sans",
    }
    assert resolved.show_theme is True
    assert resolved.show_scheme is True
    assert resolved.show_font is True


def test_preferences_reject_unknown_subsets() -> None:
    with pytest.raises(ValueError):
        WebUIPreferences(themes=("nope",))
    with pytest.raises(ValueError):
        WebUIPreferences(themes=("default",), default_theme="nope")
    with pytest.raises(ValueError):
        WebUIPreferences(fonts=("nope",))
    with pytest.raises(ValueError):
        WebUIPreferences(schemes=("auto", "auto"))
    with pytest.raises(ValueError):
        WebUIPreferences(schemes=("auto",), default_scheme="light")


def test_preferences_resolve_and_fall_back() -> None:
    preferences = WebUIPreferences(
        schemes=("auto", "light"),
        fonts=("sans", "serif"),
    )
    resolved = preferences.resolve(scheme="light", font="serif")
    assert resolved.scheme == "light"
    assert resolved.font == "serif"
    assert resolved.show_scheme is True
    # Unknown values never reach the page.
    fallback = preferences.resolve(scheme="dark", font="../../etc/passwd")
    assert fallback.scheme == "auto"
    assert fallback.font == "sans"


def test_preferences_single_options_hide_the_selectors() -> None:
    preferences = WebUIPreferences(schemes=("light",), default_scheme="light")
    resolved = preferences.resolve()
    assert resolved.show_theme is False
    assert resolved.show_scheme is False
    assert resolved.show_font is False


def test_preferences_stylesheets() -> None:
    names = WebUIPreferences.defaults().stylesheets()
    assert "themes/default.css" in names
    assert "fonts/serif.css" in names
    assert "fonts/mono.css" in names
    assert "fonts/sans.css" not in names


def test_every_registry_entry_has_a_stylesheet() -> None:
    for theme in ThemeRegistry.ids():
        assert WebUIAssets.theme_stylesheet(theme).is_file(), theme
    for font in FontRegistry.ids():
        path = WebUIAssets.font_stylesheet(font)
        if font == FontRegistry.DEFAULT:
            assert not path.exists()
        else:
            assert path.is_file(), font


def test_theme_stylesheets_define_every_color_token() -> None:
    for entry in ThemeRegistry.THEMES:
        text = WebUIAssets.theme_stylesheet(entry.id).read_text(encoding="utf-8")
        if entry.id == "default":
            # The default theme is implicit: it styles by scheme alone.
            assert any(f'[data-scheme="{scheme}"]' in text for scheme in entry.schemes)
        else:
            assert f'[data-theme="{entry.id}"]' in text, entry.id
        for token in REQUIRED_COLOR_TOKENS:
            assert text.count(f"{token}:") >= len(entry.schemes), (entry.id, token)


def test_font_packs_only_set_font_variables() -> None:
    for font in FontRegistry.ids():
        path = WebUIAssets.font_stylesheet(font)
        if not path.exists():
            continue
        text = re.sub(r"/\*.*?\*/", "", path.read_text(encoding="utf-8"), flags=re.S)
        declarations = re.findall(r"([a-z-]+)\s*:", text)
        assert declarations, font
        assert all(name.startswith("--font-") for name in declarations), (font, declarations)


def test_shared_css_uses_logical_properties_and_lf() -> None:
    for path in PACKAGE_ROOT.rglob("*.css"):
        text = path.read_text(encoding="utf-8")
        assert "\r\n" not in text, path.name
        for physical in (
            "margin-left",
            "margin-right",
            "padding-left",
            "padding-right",
            "text-align: left",
            "text-align: right",
        ):
            assert physical not in text, (path.name, physical)


def test_composer_bar_keeps_one_structure_in_every_language() -> None:
    """The actions keep their row and side; only the hint may wrap."""
    path = PACKAGE_ROOT / "static" / "css" / "50-patterns" / "chat.css"
    text = re.sub(r"/\*.*?\*/", "", path.read_text(encoding="utf-8"), flags=re.S)

    bar = text[text.index(".composer__bar {") :]
    bar = bar[: bar.index("}")]
    assert "display: grid" in bar
    assert "grid-template-columns: minmax(0, 1fr) auto" in bar
    assert '"model actions"' in bar
    assert '"hint hint"' in bar
    assert "flex-wrap: wrap" not in bar

    actions = text[text.index(".composer__actions {") :]
    actions = actions[: actions.index("}")]
    assert "flex: none" in actions

    hint = text[text.index(".composer__hint {") :]
    hint = hint[: hint.index("}")]
    assert "min-inline-size: 0" in hint
    assert "overflow-wrap: anywhere" in hint
