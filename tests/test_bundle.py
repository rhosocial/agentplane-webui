# tests/test_bundle.py

"""The generated webui.css stays in sync with its layered sources."""

from __future__ import annotations

from rhosocial.webui import CssBundle, CssLayers, WebUIAssets


def test_bundle_is_fresh() -> None:
    assert CssBundle.is_fresh(), "run python tools/build_css.py"


def test_bundle_declares_the_layer_order() -> None:
    text = CssBundle.render()
    assert text.startswith("/* src/rhosocial/webui/static/webui.css")
    assert f"@layer {', '.join(CssLayers.ORDER)};" in text
    positions = [text.index(f"@layer {layer} {{") for layer in CssLayers.ORDER]
    assert positions == sorted(positions)


def test_bundle_contains_every_source() -> None:
    text = CssBundle.render()
    for _, path in CssBundle.sources():
        source = path.read_text(encoding="utf-8").replace("\r\n", "\n").strip("\n")
        assert source in text, path


def test_bundle_covers_every_component_file() -> None:
    component = WebUIAssets.component_css_directory()
    files = {path.resolve() for path in component.rglob("*.css")}
    bundled = {path.resolve() for _, path in CssBundle.sources() if component in path.parents}
    assert files == bundled


def test_bundle_is_lf_and_deterministic() -> None:
    text = CssBundle.render()
    assert "\r\n" not in text
    assert text.endswith("\n")
    assert text == CssBundle.render()


def test_generated_stylesheet_is_the_rendered_bundle() -> None:
    assert WebUIAssets.bundle_stylesheet().read_text(encoding="utf-8") == CssBundle.render()
