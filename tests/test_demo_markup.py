# tests/test_demo_markup.py

"""Accessibility and consistency checks on the demo gallery markup.

The gallery is not shipped in the package, but it is the visual contract for
every component, so it is held to the same rules: unique ids, labelled
controls, named buttons and complete tab wiring. These checks replace an axe
run in environments without a browser; axe stays the reference tool.
"""

from __future__ import annotations

import json
import re
from html.parser import HTMLParser
from pathlib import Path

DEMO = Path(__file__).resolve().parents[1] / "demo"
DEMO_INDEX = DEMO / "index.html"
LOCALES = DEMO / "locales"
#: Attributes whose value is a message key (the others carry values).
KEY_ATTRIBUTES = (
    "data-i18n",
    "data-i18n-placeholder",
    "data-i18n-title",
    "data-i18n-aria-label",
    "data-i18n-alt",
)


class DemoMarkup(HTMLParser):
    """Collects ids, labels and the attributes the checks need."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.ids: list[str] = []
        self.controls: list[dict[str, str | None]] = []
        self.buttons: list[dict[str, str | None]] = []
        self.images: list[dict[str, str | None]] = []
        self.tabs: list[dict[str, str | None]] = []
        self.label_targets: set[str] = set()
        self._label_depth = 0
        self._button: dict[str, str | None] | None = None
        self._button_text: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        if values.get("id"):
            self.ids.append(values["id"] or "")
        if self._button is not None and (
            values.get("data-i18n") or values.get("data-i18n-aria-label")
        ):
            self._button["_has_i18n_child"] = "true"
        if tag == "label":
            self._label_depth += 1
            if values.get("for"):
                self.label_targets.add(values["for"] or "")
        elif tag in {"input", "select", "textarea"}:
            values["_wrapped"] = "true" if self._label_depth else None
            self.controls.append(values)
        elif tag == "button":
            self._button = values
            self._button_text = []
        elif tag == "img":
            self.images.append(values)
        if values.get("role") == "tab":
            self.tabs.append(values)

    def handle_data(self, data: str) -> None:
        if self._button is not None:
            self._button_text.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag == "label":
            self._label_depth = max(0, self._label_depth - 1)
        elif tag == "button" and self._button is not None:
            self._button["_text"] = "".join(self._button_text).strip()
            self.buttons.append(self._button)
            self._button = None
            self._button_text = []


def parsed() -> DemoMarkup:
    markup = DemoMarkup()
    markup.feed(DEMO_INDEX.read_text(encoding="utf-8"))
    markup.close()
    return markup


def test_ids_are_unique() -> None:
    ids = parsed().ids
    duplicates = sorted({value for value in ids if ids.count(value) > 1})
    assert duplicates == []


def test_every_control_has_a_label() -> None:
    markup = parsed()
    for control in markup.controls:
        has_label = bool(
            control.get("aria-label")
            or control.get("data-i18n-aria-label")
            or control.get("_wrapped")
            or control.get("id") in markup.label_targets
        )
        assert has_label, control


def test_every_button_has_a_name() -> None:
    for button in parsed().buttons:
        name = (
            button.get("aria-label")
            or button.get("_text")
            or button.get("title")
            or button.get("data-i18n")
            or button.get("data-i18n-aria-label")
            or button.get("_has_i18n_child")
        )
        assert name, button


def test_every_image_has_alt_text() -> None:
    for image in parsed().images:
        assert "alt" in image, image


def test_every_tab_controls_a_panel() -> None:
    markup = parsed()
    for tab in markup.tabs:
        assert tab.get("aria-controls"), tab
        assert tab["aria-controls"] in markup.ids, tab


def test_every_key_used_by_the_page_exists() -> None:
    html = DEMO_INDEX.read_text(encoding="utf-8")
    used: set[str] = set()
    for attribute in KEY_ATTRIBUTES:
        used.update(re.findall(rf'{attribute}="([^"]+)"', html))
    catalog = json.loads((LOCALES / "zh-CN.json").read_text(encoding="utf-8"))
    assert sorted(used - set(catalog)) == []


def test_catalogues_are_subsets_in_source_order() -> None:
    source = list(json.loads((LOCALES / "zh-CN.json").read_text(encoding="utf-8")))
    for path in sorted(LOCALES.glob("*.json")):
        catalog = list(json.loads(path.read_text(encoding="utf-8")))
        assert set(catalog) <= set(source), path.name
        positions = [source.index(key) for key in catalog]
        assert positions == sorted(positions), path.name
