# tools/check_chat_disclaimer.py

"""Check that the chat demo composer disclaimer renders in every language.

The chat pages are static, so this script asserts what the pages alone cannot
show: every catalogue under ``demo/chat/locales`` parses as JSON, each one
defines a non-empty ``chat.composer.disclaimer``, the six demo pages still
reference the key, the non-Latin catalogues carry their own script, and the
``.composer__hint`` rule keeps the line styled, muted and RTL safe.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Final


class ChatDisclaimerCheck:
    """Verify the disclaimer key, its catalogues, its pages and its style."""

    KEY: Final[str] = "chat.composer.disclaimer"
    PAGES: Final[tuple[str, ...]] = (
        "demo/chat-console.html",
        "demo/chat-copilot.html",
        "demo/chat-copilot-article.html",
        "demo/chat-copilot-cad.html",
        "demo/chat-copilot-slides.html",
        "demo/chat-copilot-three.html",
    )
    SCRIPTS: Final[dict[str, str]] = {
        "ar": r"[\u0600-\u06FF]",
        "zh-CN": r"[\u4e00-\u9fff]",
    }
    PHYSICAL_PROPERTIES: Final[tuple[str, ...]] = (
        "margin-left",
        "margin-right",
        "border-left",
        "border-right",
        "padding-left",
        "padding-right",
    )

    def __init__(self, root: Path) -> None:
        self.root = root
        self.locales = root / "demo" / "chat" / "locales"
        self.css = root / "demo" / "chat" / "chat.css"

    def run(self) -> int:
        failures = [
            *self.check_catalogues(),
            *self.check_pages(),
            *self.check_style(),
        ]
        if failures:
            for message in failures:
                print(f"FAIL {message}")
            return 1
        print(f"OK {self.KEY}: catalogues, pages and style all check out.")
        return 0

    def check_catalogues(self) -> list[str]:
        failures: list[str] = []
        files = sorted(self.locales.glob("*.json"))
        if not files:
            return [f"no catalogues under {self.locales}"]
        for path in files:
            tag = path.stem
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except json.JSONDecodeError as error:
                failures.append(f"{tag}: invalid JSON ({error})")
                continue
            value = data.get(self.KEY)
            if not isinstance(value, str) or not value.strip():
                failures.append(f"{tag}: missing or empty {self.KEY}")
                continue
            pattern = self.SCRIPTS.get(tag)
            if pattern is not None and re.search(pattern, value) is None:
                failures.append(f"{tag}: value is not written in its own script")
                continue
            print(f"  {tag:>6}  {value}")
        if not failures:
            print(f"  {len(files)} catalogues define {self.KEY}")
        return failures

    def check_pages(self) -> list[str]:
        failures: list[str] = []
        reference = f'data-i18n="{self.KEY}"'
        for page in self.PAGES:
            markup = (self.root / page).read_text(encoding="utf-8")
            if reference not in markup:
                failures.append(f"{page}: does not reference {self.KEY}")
        if not failures:
            print(f"  {len(self.PAGES)} pages reference {reference}")
        return failures

    def check_style(self) -> list[str]:
        css = self.css.read_text(encoding="utf-8")
        block = self.block(css, ".composer__hint")
        if block is None:
            return [f"{self.css}: no .composer__hint rule"]
        failures: list[str] = []
        if "color: var(--muted)" not in block:
            failures.append(".composer__hint: colour is not --muted")
        size = re.search(r"font-size:\s*([\d.]+)rem", block)
        if size is None or not 0.75 <= float(size.group(1)) <= 0.8:
            failures.append(".composer__hint: font-size is not around 0.75-0.8rem")
        if "margin-block" not in block:
            failures.append(".composer__hint: spacing is not on the block axis")
        background = re.search(r"background:\s*([^;]+);", block)
        if background is None or background.group(1).strip() != "none":
            failures.append(".composer__hint: has a background")
        border = re.search(r"border:\s*([^;]+);", block)
        if border is None or border.group(1).strip() != "0":
            failures.append(".composer__hint: draws a border")
        for name in self.PHYSICAL_PROPERTIES:
            if name in block:
                failures.append(f".composer__hint: uses the physical {name}")
        if "overflow-wrap" not in block:
            failures.append(".composer__hint: does not wrap on narrow screens")
        if not failures:
            print("  .composer__hint is muted, small and logical-axis only")
        return failures

    @staticmethod
    def block(css: str, selector: str) -> str | None:
        clean = re.sub(r"/\*[\s\S]*?\*/", "", css)
        for match in re.finditer(r"([^{}]*)\{([^{}]*)\}", clean):
            if match.group(1).strip() == selector:
                return match.group(2)
        return None


if __name__ == "__main__":
    raise SystemExit(ChatDisclaimerCheck(Path(__file__).resolve().parents[1]).run())
