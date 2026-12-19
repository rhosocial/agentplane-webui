# demo/chat/scenarios/article/backend.py

"""The article-editing scenario's mock service.

One ``ScenarioBackend`` subclass answers ``/scenarios/api/article/*``. Every
project (one article) and every content variant keeps its own state, so a save
in one article never leaks into another:

* ``GET  /document?project=<id>&locale=<tag>``  blocks, version and revision;
* ``POST /save``      validate blocks and bump the revision (optimistic lock);
* ``POST /suggest``   a rewrite, shorten or translate proposal for a range.

``document.json`` stays the canonical seed of the component-demo article;
``documents/<project>.<locale>.json`` holds the floor-plan articles. State
lives on the instance, which the demo server keeps for its lifetime, so a save
is visible to the next request. Validation happens before any state is
touched; every response goes through ``JsonResponse``.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from scenario_backend import JsonResponse, ScenarioBackend


class ArticleDocument:
    """One article variant: identity, blocks and the optimistic lock."""

    def __init__(self, project: str, locale: str, seed: dict[str, Any]) -> None:
        self.project = project
        self.locale = locale
        self.document_id = str(seed.get("id", f"{project}-{locale}"))
        self.title = str(seed.get("title", ""))
        self.slug = str(seed.get("slug", ""))
        self.summary = str(seed.get("summary", ""))
        self.tags = [tag for tag in seed.get("tags", []) if isinstance(tag, str)]
        self.status = str(seed.get("status", "draft"))
        self.translation_locale = str(seed.get("translationLocale", ""))
        self.version = int(seed.get("version", 1))
        self.revision = int(seed.get("revision", 1))
        self.updated_at = str(seed.get("updatedAt", ""))
        self.history = [entry for entry in seed.get("history", []) if isinstance(entry, dict)]
        self.blocks: list[dict[str, Any]] = [
            dict(block) for block in seed.get("blocks", []) if isinstance(block, dict)
        ]
        variants = seed.get("variants", {})
        translations = seed.get("translations", {})
        self.variants: dict[str, Any] = variants if isinstance(variants, dict) else {}
        self.translations: dict[str, Any] = (
            translations if isinstance(translations, dict) else {}
        )

    def snapshot(self) -> dict[str, Any]:
        return {
            "id": self.document_id,
            "project": self.project,
            "title": self.title,
            "slug": self.slug,
            "summary": self.summary,
            "tags": self.tags,
            "status": self.status,
            "locale": self.locale,
            "translationLocale": self.translation_locale,
            "version": self.version,
            "revision": self.revision,
            "updatedAt": self.updated_at,
            "history": self.history,
            "blocks": self.blocks,
            "variants": self.variants,
            "translations": self.translations,
        }


class ArticleBackend(ScenarioBackend):
    """The article scenario's state machine and router."""

    scenario = "article"

    SEED = Path(__file__).with_name("document.json")
    DOCUMENTS = Path(__file__).with_name("documents")
    DEFAULT_PROJECT = "quiet-web"
    SOURCE_LOCALE = "zh-CN"
    FALLBACK_LOCALE = "en"
    BLOCK_TYPES = frozenset(
        {
            "paragraph",
            "heading",
            "list",
            "quote",
            "alert",
            "code",
            "markdown",
            "latex",
            "table",
            "mermaid",
            "image",
            "video",
            "audio",
            "pdf",
        }
    )
    TONES = frozenset({"info", "ok", "warn", "error"})
    ACTIONS = frozenset({"rewrite", "shorten", "translate"})
    TEXT_FIELDS = (
        "text",
        "caption",
        "cite",
        "title",
        "alt",
        "language",
        "src",
        "poster",
        "transcript",
        "description",
    )
    PHRASES = (
        (r"\bin order to\b", "to"),
        (r"\bdue to the fact that\b", "because"),
        (r"\bat this point in time\b", "now"),
        (r"\bit is important to note that\b", ""),
        (r"\ba lot of\b", "many"),
        (r"\bis able to\b", "can"),
        (r"\butilize\b", "use"),
        (r"\bleverage\b", "use"),
        (r"\bvery\b\s*", ""),
        (r"\breally\b\s*", ""),
        (r"\bjust\b\s*", ""),
        (r"\bactually\b\s*", ""),
        (r"\bquite\b\s*", ""),
        (r"\s+-\s+", " — "),
    )
    MAX_BLOCKS = 500
    MAX_ROWS = 200
    MAX_TEXT = 20_000
    ID_PATTERN = re.compile(r"[\w-]{1,80}")

    def __init__(self) -> None:
        self.documents: dict[tuple[str, str], ArticleDocument] = {}
        self.register(self.DEFAULT_PROJECT, self.SEED)
        if self.DOCUMENTS.is_dir():
            for path in sorted(self.DOCUMENTS.glob("*.json")):
                project, _, locale = path.stem.partition(".")
                if project and locale:
                    self.register(project, path)

    def register(self, project: str, path: Path) -> None:
        """Read one seed file and keep it under its project and locale."""
        seed = json.loads(path.read_text(encoding="utf-8"))
        locale = str(seed.get("locale", self.FALLBACK_LOCALE))
        self.documents[(project, locale)] = ArticleDocument(project, locale, seed)

    # ---- resolution ----------------------------------------------------------
    def locales(self, project: str) -> list[str]:
        return sorted(locale for name, locale in self.documents if name == project)

    def default_locale(self, project: str) -> str | None:
        """The variant opened first: the source language, then English."""
        available = self.locales(project)
        if not available:
            return None
        for preferred in (self.SOURCE_LOCALE, self.FALLBACK_LOCALE):
            if preferred in available:
                return preferred
        return available[0]

    def resolve(self, project: Any, locale: Any) -> ArticleDocument | None:
        name = project if isinstance(project, str) and project else self.DEFAULT_PROJECT
        target = locale if isinstance(locale, str) and locale else self.default_locale(name)
        if not target:
            return None
        return self.documents.get((name, target))

    @staticmethod
    def parameter(query: dict[str, list[str]], name: str) -> str | None:
        values = query.get(name) or []
        return values[0] if values and values[0] else None

    # ---- routing -------------------------------------------------------------
    def handle_get(self, handler: Any, path: str, query: dict[str, list[str]]) -> bool:
        if path == "/document":
            project = self.parameter(query, "project")
            document = self.resolve(project, self.parameter(query, "locale"))
            if document is None:
                JsonResponse.send(handler, 404, self.missing(project))
                return True
            JsonResponse.send(handler, 200, document.snapshot())
            return True
        JsonResponse.send(handler, 404, {"error": "not_found"})
        return True

    def handle_post(self, handler: Any, path: str, payload: dict[str, Any]) -> bool:
        project = payload.get("project")
        document = self.resolve(project, payload.get("locale"))
        if document is None:
            JsonResponse.send(handler, 404, self.missing(project))
            return True
        if path == "/save":
            return self.save(handler, document, payload)
        if path == "/suggest":
            return self.suggest(handler, document, payload)
        JsonResponse.send(handler, 404, {"error": "not_found"})
        return True

    def missing(self, project: Any) -> dict[str, Any]:
        name = project if isinstance(project, str) and project else self.DEFAULT_PROJECT
        if not self.locales(name):
            return {"error": "unknown_project", "project": name}
        return {"error": "unknown_locale", "project": name}

    # ---- save ----------------------------------------------------------------
    def save(self, handler: Any, document: ArticleDocument, payload: dict[str, Any]) -> bool:
        revision = payload.get("revision")
        blocks = payload.get("blocks")
        version = payload.get("version")
        if not self.is_int(revision) or not isinstance(blocks, list):
            JsonResponse.send(handler, 422, {"error": "invalid_payload"})
            return True
        if revision != document.revision:
            JsonResponse.send(
                handler, 409, {"error": "conflict", "revision": document.revision}
            )
            return True
        if not 0 < len(blocks) <= self.MAX_BLOCKS:
            JsonResponse.send(handler, 422, {"error": "invalid_blocks"})
            return True
        normalized: list[dict[str, Any]] = []
        for block in blocks:
            value = self.normalized_block(block)
            if value is None:
                JsonResponse.send(handler, 422, {"error": "invalid_blocks"})
                return True
            normalized.append(value)
        if len({block["id"] for block in normalized}) != len(normalized):
            JsonResponse.send(handler, 422, {"error": "duplicate_block_ids"})
            return True
        title = payload.get("title")
        if isinstance(title, str) and title.strip():
            document.title = title.strip()[:200]
        document.blocks = normalized
        if self.is_int(version) and version > 0:
            document.version = version
        document.revision += 1
        document.updated_at = datetime.now(timezone.utc).isoformat()
        JsonResponse.send(
            handler,
            200,
            {
                "revision": document.revision,
                "version": document.version,
                "savedAt": document.updated_at,
            },
        )
        return True

    @staticmethod
    def is_int(value: Any) -> bool:
        return isinstance(value, int) and not isinstance(value, bool)

    def normalized_block(self, block: Any) -> dict[str, Any] | None:
        if not isinstance(block, dict):
            return None
        block_id = block.get("id")
        block_type = block.get("type")
        if not isinstance(block_id, str) or not self.ID_PATTERN.fullmatch(block_id):
            return None
        if not isinstance(block_type, str) or block_type not in self.BLOCK_TYPES:
            return None
        clean: dict[str, Any] = {"id": block_id, "type": block_type}
        for key in self.TEXT_FIELDS:
            value = block.get(key)
            if value is None:
                continue
            if not isinstance(value, str) or len(value) > self.MAX_TEXT:
                return None
            clean[key] = value
        level = block.get("level")
        if level is not None:
            if not self.is_int(level) or not 1 <= level <= 6:
                return None
            clean["level"] = level
        ordered = block.get("ordered")
        if ordered is not None:
            if not isinstance(ordered, bool):
                return None
            clean["ordered"] = ordered
        tone = block.get("tone")
        if tone is not None:
            if not isinstance(tone, str) or tone not in self.TONES:
                return None
            clean["tone"] = tone
        available = block.get("available")
        if available is not None:
            if not isinstance(available, bool):
                return None
            clean["available"] = available
        for key in ("items", "head"):
            value = block.get(key)
            if value is None:
                continue
            if not self.text_list(value):
                return None
            clean[key] = value
        rows = block.get("rows")
        if rows is not None:
            if not isinstance(rows, list) or len(rows) > self.MAX_ROWS:
                return None
            if not all(self.text_list(row) for row in rows):
                return None
            clean["rows"] = rows
        return clean

    def text_list(self, value: Any) -> bool:
        return (
            isinstance(value, list)
            and len(value) <= self.MAX_ROWS
            and all(isinstance(item, str) and len(item) <= self.MAX_TEXT for item in value)
        )

    # ---- suggest -------------------------------------------------------------
    def suggest(
        self, handler: Any, document: ArticleDocument, payload: dict[str, Any]
    ) -> bool:
        block_id = payload.get("blockId")
        field = payload.get("field", "text")
        start = payload.get("start")
        end = payload.get("end")
        action = payload.get("action")
        if (
            not isinstance(block_id, str)
            or not isinstance(field, str)
            or not self.is_int(start)
            or not self.is_int(end)
            or not isinstance(action, str)
            or action not in self.ACTIONS
        ):
            JsonResponse.send(handler, 422, {"error": "invalid_payload"})
            return True
        block = next((item for item in document.blocks if item.get("id") == block_id), None)
        if block is None:
            JsonResponse.send(handler, 404, {"error": "unknown_block"})
            return True
        text = self.field_text(block, field)
        if not 0 <= start < end <= len(text):
            JsonResponse.send(handler, 422, {"error": "invalid_range"})
            return True
        suggestion = self.proposal(
            document, action, block, field, text, text[start:end], start, end
        )
        JsonResponse.send(handler, 200, {"suggestion": suggestion})
        return True

    def field_text(self, block: dict[str, Any], field: str) -> str:
        if field in {"text", "caption", "cite", "description", "transcript"}:
            value = block.get(field, "")
            return value if isinstance(value, str) else ""
        if field.startswith("items."):
            return self.list_text(block.get("items"), field, "items.")
        if field.startswith("head."):
            return self.list_text(block.get("head"), field, "head.")
        if field.startswith("cell."):
            parts = field.split(".")
            if len(parts) != 3 or not all(part.isdigit() for part in parts[1:]):
                return ""
            rows = block.get("rows") or []
            row, column = int(parts[1]), int(parts[2])
            if row >= len(rows) or column >= len(rows[row]):
                return ""
            return str(rows[row][column])
        return ""

    @staticmethod
    def list_text(values: Any, field: str, prefix: str) -> str:
        suffix = field[len(prefix) :]
        if not suffix.isdigit() or not isinstance(values, list):
            return ""
        index = int(suffix)
        return str(values[index]) if index < len(values) else ""

    def proposal(
        self,
        document: ArticleDocument,
        action: str,
        block: dict[str, Any],
        field: str,
        text: str,
        quote: str,
        start: int,
        end: int,
    ) -> dict[str, Any] | None:
        block_id = str(block.get("id"))
        if action == "translate":
            after = document.translations.get(block_id)
            if not isinstance(after, str) or not after:
                return None
            return self.diff(action, block_id, field, 0, len(text), text, after)
        variants = document.variants.get(block_id)
        prepared = variants.get(action) if isinstance(variants, dict) else None
        if isinstance(prepared, str) and prepared and quote.strip() == text.strip():
            return self.diff(action, block_id, field, start, end, quote, prepared)
        after = self.shorten(quote) if action == "shorten" else self.rewrite(quote)
        if not after:
            return None
        return self.diff(action, block_id, field, start, end, quote, after)

    @staticmethod
    def diff(
        action: str,
        block_id: str,
        field: str,
        start: int,
        end: int,
        before: str,
        after: str,
    ) -> dict[str, Any]:
        return {
            "action": action,
            "blockId": block_id,
            "field": field,
            "start": start,
            "end": end,
            "before": before,
            "after": after,
        }

    def rewrite(self, text: str) -> str | None:
        source = text.strip()
        value = text
        for pattern, replacement in self.PHRASES:
            value = re.sub(pattern, replacement, value, flags=re.IGNORECASE)
        value = re.sub(r"\s{2,}", " ", value).strip()
        if not value or value == source:
            return None
        return value[0].upper() + value[1:]

    @staticmethod
    def shorten(text: str) -> str | None:
        source = text.strip()
        value = re.sub(r"\s*\([^)]*\)\s*", " ", source).strip()
        sentences = re.findall(r"[^.!?]+[.!?]+[\"”']?\s*", value)
        if len(sentences) > 1:
            value = sentences[0].strip()
        elif len(value.split()) > 12:
            cut = value.rfind(",", 0, int(len(value) * 0.7))
            value = f"{value[:cut]}." if cut > 0 else " ".join(value.split()[:10]) + "…"
        return value if len(value) < len(source) else None
