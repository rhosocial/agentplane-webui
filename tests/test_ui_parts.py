# tests/test_ui_parts.py

"""The UI part macros: one macro per kind, one dispatcher branch per kind."""

from __future__ import annotations

import json
import re
from enum import Enum
from types import SimpleNamespace

import pytest
from jinja2 import Environment, nodes

from rhosocial.webui import WebUIAssets

KINDS: tuple[str, ...] = (
    "ui_text",
    "ui_markdown",
    "ui_form",
    "ui_confirm",
    "ui_choice",
    "ui_diff",
    "ui_table",
    "ui_media",
    "ui_error",
)


class StandInKind(str, Enum):
    """Mirrors the wire discriminator: a str enum compares equal to its value."""

    UI_TEXT = "ui_text"


def template_text() -> str:
    return WebUIAssets.ui_parts_template().read_text(encoding="utf-8")


def parsed() -> nodes.Template:
    return Environment().parse(template_text())


def macro_names() -> set[str]:
    return {node.name for node in parsed().find_all(nodes.Macro)}


def dispatched_kinds() -> set[str]:
    kinds: set[str] = set()
    for node in parsed().find_all(nodes.Compare):
        if not isinstance(node.expr, nodes.Getattr) or node.expr.attr != "kind":
            continue
        for operand in node.ops:
            if operand.op != "eq":
                continue
            if isinstance(operand.expr, nodes.Const) and isinstance(operand.expr.value, str):
                kinds.add(operand.expr.value)
    return kinds


def sample_parts() -> dict[str, SimpleNamespace]:
    return {
        "ui_text": SimpleNamespace(kind="ui_text", id="p-text", text="Saved", tone="notice"),
        "ui_markdown": SimpleNamespace(kind="ui_markdown", id="p-md", markdown="**bold**"),
        "ui_form": SimpleNamespace(
            kind="ui_form",
            id="p-form",
            title="Edit",
            action="article.update",
            submit_label="Submit",
            fields=(
                SimpleNamespace(name="title", label="Title", field_type="text"),
                SimpleNamespace(name="body", label="Body", field_type="textarea"),
                SimpleNamespace(name="kind", label="Kind", field_type="select"),
                SimpleNamespace(name="draft", label="Draft", field_type="checkbox"),
                SimpleNamespace(name="count", label="Count", field_type="number"),
                SimpleNamespace(name="date", label="Date", field_type="date"),
            ),
        ),
        "ui_confirm": SimpleNamespace(
            kind="ui_confirm",
            id="p-confirm",
            prompt="Apply?",
            action="suggestion.decide",
            confirm_label="Confirm",
            cancel_label="Cancel",
            values={"suggestion_id": "s-1"},
        ),
        "ui_choice": SimpleNamespace(
            kind="ui_choice",
            id="p-choice",
            prompt="Pick",
            action="tone.pick",
            options=(SimpleNamespace(value="a", label="A"), SimpleNamespace(value="b", label="B")),
        ),
        "ui_diff": SimpleNamespace(
            kind="ui_diff", id="p-diff", before="old", after="new", label="Title"
        ),
        "ui_table": SimpleNamespace(
            kind="ui_table", id="p-table", columns=("name", "runs"), rows=(("build", "3"),)
        ),
        "ui_media": SimpleNamespace(
            kind="ui_media", id="p-media", media_id="media-1", alt="Chart", caption="Runs"
        ),
        "ui_error": SimpleNamespace(
            kind="ui_error", id="p-error", code="timeout", message="Timed out", retryable=True
        ),
    }


def render(kind: str) -> str:
    module = Environment().from_string(template_text()).module
    return str(module.ui_part(sample_parts()[kind]))


@pytest.mark.parametrize("kind", KINDS)
def test_every_kind_has_a_macro(kind: str) -> None:
    assert f"ui_{kind.removeprefix('ui_')}" in macro_names()


@pytest.mark.parametrize("kind", KINDS)
def test_the_dispatcher_maps_every_kind(kind: str) -> None:
    assert kind in dispatched_kinds()


def test_the_dispatcher_maps_no_other_kind() -> None:
    assert dispatched_kinds() == set(KINDS)


@pytest.mark.parametrize("kind", KINDS)
def test_every_kind_renders_its_component(kind: str) -> None:
    assert f"ui-part--{kind.removeprefix('ui_')}" in render(kind)


@pytest.mark.parametrize("kind", KINDS)
def test_every_kind_has_styles(kind: str) -> None:
    css = (WebUIAssets.component_css_directory() / "50-patterns" / "ui-parts.css").read_text(
        encoding="utf-8"
    )
    assert f".ui-{kind.removeprefix('ui_')}" in css


def test_a_str_enum_kind_dispatches_like_the_wire_value() -> None:
    module = Environment().from_string(template_text()).module
    part = SimpleNamespace(kind=StandInKind.UI_TEXT, id="p", text="x", tone="muted")
    assert "ui-part--text" in str(module.ui_part(part))


def test_every_i18n_key_used_by_the_macros_exists() -> None:
    keys = set(re.findall(r'data-i18n(?:-\w+)?="([^"]+)"', template_text()))
    assert keys
    catalog = json.loads(
        (WebUIAssets.static_directory() / "messages" / "en.json").read_text(encoding="utf-8")
    )
    assert keys <= set(catalog)
