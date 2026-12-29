# tests/test_assets.py

"""The shared assets exist, stay framework-free and define the expected vocabulary."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from rhosocial.webui import WebUIAssets

PACKAGE_ROOT = Path(__file__).resolve().parents[1] / "src" / "rhosocial" / "webui"


def test_stylesheets_exist_in_load_order() -> None:
    names = WebUIAssets.stylesheet_names()
    assert names == ("tokens.css", "base.css")
    for path in WebUIAssets.stylesheets():
        assert path.is_file()
        assert path.stat().st_size > 0


def test_tokens_define_the_shared_vocabulary() -> None:
    text = (WebUIAssets.static_directory() / "tokens.css").read_text(encoding="utf-8")
    assert ":root" in text
    assert "prefers-color-scheme: dark" in text
    for token in (
        "--bg",
        "--surface",
        "--border",
        "--text",
        "--muted",
        "--accent",
        "--danger",
        "--radius",
    ):
        assert f"{token}:" in text
    assert "margin-left" not in text


def test_base_uses_tokens_and_logical_properties() -> None:
    text = (WebUIAssets.static_directory() / "base.css").read_text(encoding="utf-8")
    assert "var(--text)" in text
    assert "var(--border)" in text
    assert "select" in text
    assert ".sr-only" in text
    for physical in (
        "margin-left",
        "margin-right",
        "padding-left",
        "padding-right",
        "text-align: left",
        "text-align: right",
    ):
        assert physical not in text
    # Every colour comes from a token, never a literal.
    assert "#" not in text


def test_package_imports_no_web_framework() -> None:
    for path in PACKAGE_ROOT.rglob("*.py"):
        text = path.read_text(encoding="utf-8")
        for forbidden in (
            "import fastapi",
            "import flask",
            "import jinja2",
            "from fastapi",
            "from flask",
            "from jinja2",
        ):
            assert forbidden not in text, f"{path} imports {forbidden}"


def test_assets_are_inside_the_package() -> None:
    root = WebUIAssets.root()
    assert WebUIAssets.static_directory() == root / "static"
    for path in WebUIAssets.stylesheets():
        assert path.parent == WebUIAssets.static_directory()


def test_static_directory_has_no_unexpected_files() -> None:
    names = {path.name for path in WebUIAssets.static_directory().iterdir() if path.is_file()}
    assert names == {*WebUIAssets.stylesheet_names(), WebUIAssets.bundle_stylesheet().name}


@pytest.mark.parametrize("name", ["tokens.css", "base.css", "webui.css"])
def test_stylesheets_end_with_lf(name: str) -> None:
    data = (WebUIAssets.static_directory() / name).read_bytes()
    assert b"\r\n" not in data
    assert data.endswith(b"\n")


def test_i18n_module_ships_and_is_framework_free() -> None:
    path = WebUIAssets.i18n_script()
    assert path.is_file()
    text = path.read_text(encoding="utf-8")
    assert "export class WebUII18n" in text
    for line in text.splitlines():
        if line.startswith("import "):
            assert 'from "./' in line, line
    assert "\r\n" not in text


def test_javascript_modules_are_framework_free() -> None:
    names = [path.name for path in WebUIAssets.javascript_modules()]
    for expected in (
        "caption.js",
        "context-meter.js",
        "copy.js",
        "dialog.js",
        "disclosure.js",
        "i18n.js",
        "menu.js",
        "message.js",
        "pagination.js",
        "shortcut.js",
        "tabs.js",
        "toast.js",
        "tooltip.js",
    ):
        assert expected in names
    for path in WebUIAssets.javascript_modules():
        text = path.read_text(encoding="utf-8")
        assert text.startswith(f"// src/rhosocial/webui/static/js/{path.name}")
        # Only sibling modules may be imported: no package, no CDN, no build.
        for line in text.splitlines():
            if line.startswith("import "):
                assert 'from "./' in line, (path.name, line)
        assert "\r\n" not in text


def test_assist_components_ship_in_their_layers() -> None:
    component = WebUIAssets.component_css_directory()
    located = {path.name: path.parent.name for path in component.rglob("*.css")}
    expected = {
        "assist-caption.css": "40-composites",
        "assist-change.css": "40-composites",
        "assist-context.css": "50-patterns",
        "assist-thread.css": "50-patterns",
        "assist-tool.css": "50-patterns",
    }
    for name, layer in expected.items():
        assert located.get(name) == layer, name


def test_component_css_uses_tokens_not_literal_colours() -> None:
    for path in WebUIAssets.component_css_directory().rglob("*.css"):
        text = path.read_text(encoding="utf-8")
        assert not re.search(r"#[0-9a-fA-F]{3,8}\b", text), path
        assert not re.search(r"\b(?:rgb|rgba|hsl|hsla)\(", text), path
