# tests/test_contrast.py

"""WCAG contrast of the shipped palettes.

Every theme block is parsed for its colour tokens; text and the filled
accent/danger surfaces must stay readable. Muted text is deliberately not
checked: it is used for secondary labels and palettes tune it by design.
"""

from __future__ import annotations

import re
from pathlib import Path

from rhosocial.webui import WebUIAssets

BLOCK = re.compile(r"\{(?P<body>[^{}]*)\}", re.S)
TOKEN = re.compile(r"--(?P<name>[a-z0-9-]+):\s*(?P<value>#[0-9a-fA-F]{6}|var\(--[a-z0-9-]+\))")
MIN_TEXT = 4.5
MIN_SURFACE = 3.0


class Contrast:
    """Relative luminance and contrast ratios from WCAG 2.2."""

    @staticmethod
    def channel(value: int) -> float:
        srgb = value / 255
        return srgb / 12.92 if srgb <= 0.04045 else ((srgb + 0.055) / 1.055) ** 2.4

    @classmethod
    def luminance(cls, colour: str) -> float:
        text = colour.lstrip("#")
        red, green, blue = (int(text[index : index + 2], 16) for index in (0, 2, 4))
        return 0.2126 * cls.channel(red) + 0.7152 * cls.channel(green) + 0.0722 * cls.channel(blue)

    @classmethod
    def ratio(cls, first: str, second: str) -> float:
        high, low = sorted((cls.luminance(first), cls.luminance(second)), reverse=True)
        return (high + 0.05) / (low + 0.05)

    @classmethod
    def palette(cls, body: str) -> dict[str, str]:
        values: dict[str, str] = {}
        for match in TOKEN.finditer(body):
            value = match.group("value")
            if value.startswith("var(--"):
                name = value[4:-1]
                if name in values:
                    value = values[name]
                else:
                    continue
            values[f"--{match.group('name')}"] = value
        return values


def stylesheets() -> list[Path]:
    static = WebUIAssets.static_directory()
    return [static / "tokens.css", *sorted((static / "themes").glob("*.css"))]


def test_text_and_surfaces_keep_contrast() -> None:
    failures: list[str] = []
    for path in stylesheets():
        text = path.read_text(encoding="utf-8")
        for number, match in enumerate(BLOCK.finditer(text), start=1):
            palette = Contrast.palette(match.group("body"))
            if "--bg" not in palette or "--text" not in palette:
                continue
            label = f"{path.name} block {number}"
            if Contrast.ratio(palette["--bg"], palette["--text"]) < MIN_TEXT:
                failures.append(f"{label}: text on bg")
            if (
                "--accent" in palette
                and Contrast.ratio(palette["--bg"], palette["--accent"]) < MIN_SURFACE
            ):
                failures.append(f"{label}: accent on bg")
            for foreground, background in (
                ("--on-accent", "--accent"),
                ("--on-danger", "--danger"),
            ):
                if background in palette:
                    # A block that does not set the foreground inherits white
                    # from the root tokens: check that worst case too.
                    value = palette.get(foreground, "#ffffff")
                    if Contrast.ratio(value, palette[background]) < MIN_TEXT:
                        failures.append(f"{label}: {foreground} on {background}")
    assert failures == []
