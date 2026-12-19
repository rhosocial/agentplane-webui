# demo/chat/scenarios/slides/backend.py

"""The slides scenario's mock service: deck load, save and proposal patches.

The demo deck is also demo copy: every seed text is a catalogue key that this
service resolves from the scenario's own locale files, so the page and the
mock share one source. The deck, its version and the proposals handed out are
kept in the instance; the demo server creates one instance at startup and
routes ``/scenarios/api/slides/<path>`` here.
"""

from __future__ import annotations

import copy
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from scenario_backend import JsonResponse, ScenarioBackend


class ScenarioCatalog:
    """One language's messages, with the source language as the fallback."""

    SOURCE = "zh-CN"

    def __init__(self, messages: dict[str, str], fallback: dict[str, str]) -> None:
        self.messages = messages
        self.fallback = fallback

    @classmethod
    def directory(cls) -> Path:
        return Path(__file__).resolve().parent / "locales"

    @classmethod
    def path(cls, language: str) -> Path:
        return cls.directory() / f"{language}.json"

    @classmethod
    def read(cls, language: str) -> dict[str, str]:
        try:
            data = json.loads(cls.path(language).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        if not isinstance(data, dict):
            return {}
        return {str(key): str(value) for key, value in data.items()}

    @classmethod
    def load(cls, language: str) -> ScenarioCatalog:
        messages = cls.read(language)
        fallback = messages if language == cls.SOURCE else cls.read(cls.SOURCE)
        return cls(messages, fallback)

    def text(self, key: str) -> str:
        if not key:
            return ""
        value = self.messages.get(key, self.fallback.get(key))
        return value if value is not None else key


class SlidesBackend(ScenarioBackend):
    """Deck load and save plus proposal patches for the slides Copilot."""

    scenario = "slides"

    LANGUAGE = re.compile(r"^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{2,8})*$")
    SLIDE_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
    LAYOUTS = ("title", "bullets", "split", "quote", "closing")
    THEMES = ("aurora", "paper", "noir")
    DIRECTIONS = ("ltr", "rtl")
    INTENTS = ("restructure", "rewrite", "reorder", "retitle")
    DECK_FIELDS = (
        "id",
        "title",
        "subtitle",
        "version",
        "locale",
        "dir",
        "theme",
        "selectedId",
        "slides",
    )
    SLIDE_FIELDS = ("id", "layout", "title", "subtitle", "body", "notes", "dir")
    MAX_SLIDES = 100
    MAX_IDS = 50
    MAX_TEXT = 2000
    MAX_TITLE = 300
    MAX_VERSION = 1_000_000
    SEED_VERSION = 3
    SEED_LANGUAGE = ScenarioCatalog.SOURCE

    #: The seeded deck: text fields are catalogue keys; body is one key per
    #: line, so the mock service and the page render the same demo copy.
    SEED_SLIDES = (
        {
            "id": "s1",
            "layout": "title",
            "title": "slide.s1.title",
            "subtitle": "slide.s1.subtitle",
            "body": (),
            "notes": "",
        },
        {
            "id": "s2",
            "layout": "bullets",
            "title": "slide.s2.title",
            "subtitle": "",
            "body": ("slide.s2.b1", "slide.s2.b2", "slide.s2.b3"),
            "notes": "slide.s2.notes",
        },
        {
            "id": "s3",
            "layout": "split",
            "title": "slide.s3.title",
            "subtitle": "",
            "body": ("slide.s3.b1", "slide.s3.b2"),
            "notes": "slide.s3.notes",
        },
        {
            "id": "s4",
            "layout": "quote",
            "title": "slide.s4.quote",
            "subtitle": "slide.s4.attribution",
            "body": (),
            "notes": "",
        },
        {
            "id": "s5",
            "layout": "closing",
            "title": "slide.s5.title",
            "subtitle": "slide.s5.subtitle",
            "body": (),
            "notes": "",
        },
    )

    #: Catalogue keys that improve the first selected slides.
    RETITLE_KEYS = ("slide.s2.title.new", "slide.s3.title.new")

    def __init__(self) -> None:
        self.deck: dict[str, Any] | None = None
        self.saved_at: str | None = None
        self.pristine = True
        self.proposals: dict[str, dict[str, Any]] = {}
        self.proposal_seq = 0

    # ---- routing ------------------------------------------------------------
    def handle_get(self, handler: Any, path: str, query: dict[str, list[str]]) -> bool:
        if path == "/deck":
            language = self.resolve_language(query.get("lang", [""])[0])
            # Until the deck is edited, a new page load may pick its language.
            deck = self.current_deck(language, reseed=True)
            JsonResponse.send(handler, 200, {"deck": deck, "savedAt": self.saved_at})
            return True
        JsonResponse.send(handler, 404, {"error": "not_found"})
        return True

    def handle_post(self, handler: Any, path: str, payload: dict[str, Any]) -> bool:
        routes = {"/save": self.save, "/propose": self.propose, "/apply": self.apply}
        route = routes.get(path)
        if route is None:
            JsonResponse.send(handler, 404, {"error": "not_found"})
            return True
        route(handler, payload)
        return True

    # ---- deck ---------------------------------------------------------------
    def current_deck(self, language: str, reseed: bool = False) -> dict[str, Any]:
        if self.deck is None or (reseed and self.pristine):
            self.deck = self.seed_deck(language)
        return copy.deepcopy(self.deck)

    def seed_deck(self, language: str) -> dict[str, Any]:
        catalog = ScenarioCatalog.load(language)
        slides = [self.seed_slide(spec, catalog) for spec in self.SEED_SLIDES]
        return {
            "id": "deck-q4",
            "title": catalog.text("deck.title"),
            "subtitle": catalog.text("deck.subtitle"),
            "version": self.SEED_VERSION,
            "locale": language,
            "dir": "ltr",
            "theme": "aurora",
            "selectedId": "s2",
            "slides": slides,
        }

    def seed_slide(self, spec: dict[str, Any], catalog: ScenarioCatalog) -> dict[str, Any]:
        body = "\n".join(catalog.text(key) for key in spec["body"])
        return {
            "id": spec["id"],
            "layout": spec["layout"],
            "title": catalog.text(spec["title"]),
            "subtitle": catalog.text(spec["subtitle"]),
            "body": body,
            "notes": catalog.text(spec["notes"]),
            "dir": "ltr",
        }

    @classmethod
    def resolve_language(cls, tag: str) -> str:
        candidate = str(tag or "").strip()
        if cls.LANGUAGE.match(candidate) and ScenarioCatalog.path(candidate).is_file():
            return candidate
        return cls.SEED_LANGUAGE

    @staticmethod
    def timestamp() -> str:
        return datetime.now(timezone.utc).isoformat(timespec="seconds")

    # ---- save ---------------------------------------------------------------
    def save(self, handler: Any, payload: dict[str, Any]) -> None:
        deck = self.validate_deck(payload.get("deck"))
        if deck is None:
            JsonResponse.send(handler, 422, {"error": "invalid_deck"})
            return
        current = self.current_deck(deck["locale"])
        version = current["version"]
        if self.content_changed(current, deck):
            version = max(version + 1, deck["version"])
        else:
            version = max(version, deck["version"])
        deck["version"] = version
        self.deck = deck
        self.pristine = False
        self.saved_at = self.timestamp()
        JsonResponse.send(handler, 200, {"version": version, "savedAt": self.saved_at})

    @staticmethod
    def content_changed(current: dict[str, Any], deck: dict[str, Any]) -> bool:
        keys = ("title", "subtitle", "locale", "dir", "theme", "slides")
        return any(current.get(key) != deck.get(key) for key in keys)

    # ---- proposal -----------------------------------------------------------
    def propose(self, handler: Any, payload: dict[str, Any]) -> None:
        deck = self.current_deck(self.SEED_LANGUAGE)
        slide_ids = self.slide_ids(payload.get("slideIds"), deck)
        if slide_ids is None:
            JsonResponse.send(handler, 422, {"error": "invalid_selection"})
            return
        intent = payload.get("intent", "restructure")
        if not isinstance(intent, str) or intent not in self.INTENTS:
            JsonResponse.send(handler, 422, {"error": "invalid_intent"})
            return
        proposal = self.build_proposal(deck, slide_ids, intent)
        self.proposals[proposal["id"]] = proposal
        JsonResponse.send(handler, 200, {"proposal": copy.deepcopy(proposal)})

    def build_proposal(
        self, deck: dict[str, Any], slide_ids: list[str], intent: str
    ) -> dict[str, Any]:
        self.proposal_seq += 1
        order = {slide["id"]: index for index, slide in enumerate(deck["slides"])}
        moves = []
        target = slide_ids[-1]
        if order.get(target, 1) > 1:
            moves.append({"id": target, "toIndex": 1})
        catalog = ScenarioCatalog.load(deck["locale"])
        retitles = [
            {"id": slide_id, "title": catalog.text(key)}
            for slide_id, key in zip(slide_ids, self.RETITLE_KEYS, strict=False)
        ]
        return {
            "id": f"p{self.proposal_seq}",
            "baseVersion": deck["version"],
            "intent": intent,
            "moves": moves,
            "retitles": retitles,
            "summary": {"moves": len(moves), "retitles": len(retitles)},
        }

    # ---- apply --------------------------------------------------------------
    def apply(self, handler: Any, payload: dict[str, Any]) -> None:
        proposal_id = payload.get("id")
        if not isinstance(proposal_id, str) or not self.SLIDE_ID.match(proposal_id):
            JsonResponse.send(handler, 422, {"error": "invalid_proposal"})
            return
        proposal = self.proposals.get(proposal_id)
        if proposal is None:
            JsonResponse.send(handler, 404, {"error": "unknown_proposal"})
            return
        deck = self.current_deck(self.SEED_LANGUAGE)
        if not proposal.get("applied"):
            self.patch_deck(deck, proposal)
            proposal["applied"] = deck["version"]
            self.deck = deck
            self.pristine = False
            self.saved_at = self.timestamp()
        JsonResponse.send(
            handler,
            200,
            {"deck": copy.deepcopy(deck), "version": deck["version"], "savedAt": self.saved_at},
        )

    def patch_deck(self, deck: dict[str, Any], proposal: dict[str, Any]) -> None:
        slides = deck["slides"]
        for move in proposal["moves"]:
            source = next((i for i, slide in enumerate(slides) if slide["id"] == move["id"]), -1)
            if source < 0:
                continue
            slide = slides.pop(source)
            target = max(0, min(int(move["toIndex"]), len(slides)))
            slides.insert(target, slide)
        for retitle in proposal["retitles"]:
            slide = next((item for item in slides if item["id"] == retitle["id"]), None)
            if slide is not None:
                slide["title"] = retitle["title"]
        deck["version"] += 1
        known = {slide["id"] for slide in slides}
        if deck["selectedId"] not in known:
            deck["selectedId"] = slides[0]["id"] if slides else None

    # ---- validation ---------------------------------------------------------
    @classmethod
    def slide_ids(cls, value: Any, deck: dict[str, Any]) -> list[str] | None:
        if not isinstance(value, list) or not 1 <= len(value) <= cls.MAX_IDS:
            return None
        known = {slide["id"] for slide in deck["slides"]}
        ids: list[str] = []
        for item in value:
            if not isinstance(item, str) or item not in known or item in ids:
                return None
            ids.append(item)
        return ids

    @classmethod
    def validate_deck(cls, value: Any) -> dict[str, Any] | None:
        if not isinstance(value, dict) or set(value) != set(cls.DECK_FIELDS):
            return None
        if not cls.valid_id(value.get("id")):
            return None
        if not cls.valid_text(value.get("title"), cls.MAX_TITLE):
            return None
        if not cls.valid_text(value.get("subtitle"), cls.MAX_TITLE):
            return None
        version = value.get("version")
        if not isinstance(version, int) or isinstance(version, bool):
            return None
        if not 0 <= version <= cls.MAX_VERSION:
            return None
        locale = value.get("locale")
        if not isinstance(locale, str) or not cls.LANGUAGE.match(locale):
            return None
        if value.get("dir") not in cls.DIRECTIONS:
            return None
        if value.get("theme") not in cls.THEMES:
            return None
        slides = value.get("slides")
        if not isinstance(slides, list) or len(slides) > cls.MAX_SLIDES:
            return None
        checked = []
        for slide in slides:
            validated = cls.validate_slide(slide)
            if validated is None:
                return None
            checked.append(validated)
        ids = [slide["id"] for slide in checked]
        if len(set(ids)) != len(ids):
            return None
        selected = value.get("selectedId")
        if selected is not None and selected not in ids:
            return None
        return {
            "id": value["id"],
            "title": value["title"],
            "subtitle": value["subtitle"],
            "version": version,
            "locale": locale,
            "dir": value["dir"],
            "theme": value["theme"],
            "selectedId": selected,
            "slides": checked,
        }

    @classmethod
    def validate_slide(cls, value: Any) -> dict[str, Any] | None:
        if not isinstance(value, dict) or set(value) != set(cls.SLIDE_FIELDS):
            return None
        if not cls.valid_id(value.get("id")):
            return None
        if value.get("layout") not in cls.LAYOUTS:
            return None
        if value.get("dir") not in cls.DIRECTIONS:
            return None
        for name in ("title", "subtitle"):
            if not cls.valid_text(value.get(name), cls.MAX_TITLE):
                return None
        for name in ("body", "notes"):
            if not cls.valid_text(value.get(name), cls.MAX_TEXT):
                return None
        return {name: value[name] for name in cls.SLIDE_FIELDS}

    @classmethod
    def valid_id(cls, value: Any) -> bool:
        return isinstance(value, str) and bool(cls.SLIDE_ID.match(value))

    @staticmethod
    def valid_text(value: Any, limit: int) -> bool:
        return isinstance(value, str) and len(value) <= limit
