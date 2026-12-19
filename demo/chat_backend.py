# demo/chat_backend.py

"""Demo-only chat backend: sessions, SSE events and a scripted agent.

No model call and no dependency outside the standard library. The protocol
mirrors what a real harness emits, the script lives in ``chat-script.json``
and the text lives in the per-language catalogues, so the demo's content
changes without touching code.
"""

from __future__ import annotations

import json
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
SCRIPT_PATH = ROOT / "demo" / "chat-script.json"
LOCALES = ROOT / "demo" / "chat" / "locales"
FALLBACK = "zh-CN"
MAX_BODY = 1_000_000
EVENT_BUFFER = 2_000
CHUNK_DELAY = 0.02


@dataclass(frozen=True)
class ChatEvent:
    """One server-sent event with a monotonic id for resume."""

    seq: int
    name: str
    data: dict[str, Any]

    def encode(self) -> str:
        payload = json.dumps(self.data, ensure_ascii=False)
        return f"id: {self.seq}\nevent: {self.name}\ndata: {payload}\n\n"


class Catalog:
    """One language's messages, loaded from disk with a source fallback."""

    def __init__(self, language: str) -> None:
        self.language = language
        self.messages = self.load(language)
        self.fallback = self.messages if language == FALLBACK else self.load(FALLBACK)

    @staticmethod
    def load(language: str) -> dict[str, str]:
        path = LOCALES / f"{language}.json"
        if not path.is_file():
            path = LOCALES / f"{FALLBACK}.json"
        if not path.is_file():
            return {}
        return json.loads(path.read_text(encoding="utf-8"))

    def get(self, key: str) -> str:
        return self.messages.get(key) or self.fallback.get(key) or key


@dataclass
class ChatSession:
    """State of one conversation: events, artifacts, pending requests."""

    id: str
    scenario: str
    language: str
    role: str
    catalog: Catalog
    turn: int = 0
    artifacts: dict[str, dict[str, Any]] = field(default_factory=dict)
    _condition: threading.Condition = field(default_factory=threading.Condition)
    _events: list[ChatEvent] = field(default_factory=list)
    _seq: int = 0
    _running: bool = False
    _cancelled: bool = False
    _decision: dict[str, str] | None = None
    _answer: dict[str, Any] | None = None

    def t(self, key: str) -> str:
        return self.catalog.get(key)

    # ---- events -------------------------------------------------------------
    def publish(self, name: str, data: dict[str, Any]) -> ChatEvent:
        with self._condition:
            self._seq += 1
            event = ChatEvent(self._seq, name, data)
            self._events.append(event)
            if len(self._events) > EVENT_BUFFER:
                del self._events[: len(self._events) - EVENT_BUFFER]
            self._condition.notify_all()
            return event

    def events_after(self, seq: int) -> list[ChatEvent]:
        with self._condition:
            return [event for event in self._events if event.seq > seq]

    def wait_for_events(self, seq: int, timeout: float = 1.0) -> list[ChatEvent]:
        with self._condition:
            events = [event for event in self._events if event.seq > seq]
            if not events:
                self._condition.wait(timeout)
                events = [event for event in self._events if event.seq > seq]
            return events

    # ---- run state ----------------------------------------------------------
    def begin_run(self) -> bool:
        with self._condition:
            if self._running:
                return False
            self._running = True
            self._cancelled = False
            return True

    def end_run(self) -> None:
        with self._condition:
            self._running = False
            self._condition.notify_all()

    def cancel(self) -> None:
        with self._condition:
            self._cancelled = True
            self._condition.notify_all()

    @property
    def running(self) -> bool:
        with self._condition:
            return self._running

    @property
    def cancelled(self) -> bool:
        with self._condition:
            return self._cancelled

    # ---- client answers -----------------------------------------------------
    def wait_decision(self, call_id: str) -> str:
        with self._condition:
            while self._decision is None or self._decision.get("callId") != call_id:
                self._condition.wait(0.5)
                if self._cancelled:
                    return "deny"
            decision = self._decision["decision"]
            self._decision = None
            return decision

    def decide(self, call_id: str, decision: str) -> None:
        with self._condition:
            self._decision = {"callId": call_id, "decision": decision}
            self._condition.notify_all()

    def wait_answer(self, elicitation_id: str) -> dict[str, Any]:
        with self._condition:
            while self._answer is None or self._answer.get("elicitationId") != elicitation_id:
                self._condition.wait(0.5)
                if self._cancelled:
                    return {"action": "cancel", "content": {}}
            answer = self._answer
            self._answer = None
            return answer

    def answer(self, elicitation_id: str, action: str, content: dict[str, Any]) -> None:
        with self._condition:
            self._answer = {"elicitationId": elicitation_id, "action": action, "content": content}
            self._condition.notify_all()

    # ---- artifacts ----------------------------------------------------------
    def add_artifact_version(
        self,
        artifact_id: str,
        content: str,
        title: str,
        kind: str = "code",
        language: str | None = None,
        base_version: int | None = None,
    ) -> int | None:
        with self._condition:
            artifact = self.artifacts.setdefault(
                artifact_id,
                {
                    "id": artifact_id,
                    "title": title,
                    "kind": kind,
                    "language": language,
                    "versions": [],
                },
            )
            versions = artifact["versions"]
            if base_version is not None and base_version != len(versions):
                return None
            versions.append({"version": len(versions) + 1, "content": content})
            self._condition.notify_all()
            return len(versions)


class ChatStore:
    """Creates and finds sessions; loads the script once."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._sessions: dict[str, ChatSession] = {}
        self._scripts: dict[str, Any] = json.loads(SCRIPT_PATH.read_text(encoding="utf-8"))

    def script(self, scenario: str) -> dict[str, Any]:
        scenarios = self._scripts.get("scenarios", {})
        return scenarios.get(scenario, {})

    def scenarios(self) -> dict[str, Any]:
        return self._scripts.get("scenarios", {})

    def create(self, scenario: str, language: str, role: str) -> ChatSession:
        session = ChatSession(
            id=uuid.uuid4().hex,
            scenario=scenario,
            language=language,
            role=role,
            catalog=Catalog(language),
        )
        with self._lock:
            self._sessions[session.id] = session
        return session

    def get(self, session_id: str) -> ChatSession | None:
        with self._lock:
            return self._sessions.get(session_id)

    def reset(self, session_id: str) -> ChatSession | None:
        with self._lock:
            old = self._sessions.get(session_id)
            if old is None:
                return None
            session = ChatSession(
                id=old.id,
                scenario=old.scenario,
                language=old.language,
                role=old.role,
                catalog=old.catalog,
            )
            self._sessions[session_id] = session
            return session


class ScriptedAgent:
    """Replays a scripted turn, pausing for approvals and elicitations."""

    def __init__(self, session: ChatSession, script: dict[str, Any]) -> None:
        self.session = session
        self.script = script
        self._emitters = {
            "thinking": self.emit_thinking,
            "text": self.emit_text,
            "code": self.emit_code,
            "preview": self.emit_preview,
            "tool": self.emit_tool,
            "elicitation": self.emit_elicitation,
            "artifact": self.emit_artifact,
            "table": self.emit_table,
            "receipt": self.emit_receipt,
            "delegated": self.emit_delegated,
            "confirm": self.emit_confirm,
            "clarify": self.emit_clarify,
            "error": self.emit_error,
        }

    # ---- entry --------------------------------------------------------------
    def start(self, text: str, references: list[dict[str, Any]]) -> bool:
        if not self.session.begin_run():
            return False
        thread = threading.Thread(
            target=self.run, args=(text, references), daemon=True, name=f"agent-{self.session.id}"
        )
        thread.start()
        return True

    def run(self, text: str, references: list[dict[str, Any]]) -> None:
        session = self.session
        run_id = f"run_{uuid.uuid4().hex[:8]}"
        try:
            turns = self.script.get("turns", [])
            turn = turns[min(session.turn, len(turns) - 1)] if turns else {}
            session.turn += 1
            self.publish(
                "message.started",
                {
                    "messageId": f"user_{uuid.uuid4().hex[:8]}",
                    "role": "user",
                    "text": text,
                    "references": references,
                },
            )
            message_id = f"asst_{uuid.uuid4().hex[:8]}"
            self.publish("message.started", {"messageId": message_id, "role": "assistant"})
            for block in turn.get("blocks", []):
                if session.cancelled:
                    break
                emitter = self._emitters.get(block.get("kind", ""))
                if emitter is not None:
                    emitter(block, message_id)
            self.publish(
                "message.finished",
                {
                    "messageId": message_id,
                    "usage": {"inputTokens": 812, "outputTokens": 356, "cost": 0.0042},
                    "stopReason": "cancelled" if session.cancelled else "end_turn",
                },
            )
            self.publish("done", {"runId": run_id})
        finally:
            session.end_run()

    def publish(self, name: str, data: dict[str, Any]) -> None:
        self.session.publish(name, data)

    def stream_text(self, name: str, message_id: str, text: str, chunks: int, delay: float) -> None:
        size = max(1, len(text) // max(1, chunks))
        for index in range(0, len(text), size):
            if self.session.cancelled:
                return
            self.publish(name, {"messageId": message_id, "delta": text[index : index + size]})
            time.sleep(delay)

    # ---- emitters -----------------------------------------------------------
    def emit_thinking(self, block: dict[str, Any], message_id: str) -> None:
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {"type": "thinking", "text": "", "state": "streaming"},
            },
        )
        self.stream_text(
            "thinking.delta",
            message_id,
            self.session.t(block["key"]),
            int(block.get("chunks", 8)),
            float(block.get("delay", CHUNK_DELAY)),
        )
        self.publish(
            "part.updated",
            {
                "messageId": message_id,
                "part": {"type": "thinking", "state": "done", "durationMs": 2400},
            },
        )

    def emit_text(self, block: dict[str, Any], message_id: str) -> None:
        self.publish(
            "part.added", {"messageId": message_id, "part": {"type": "text", "markdown": ""}}
        )
        self.stream_text(
            "content.delta",
            message_id,
            self.session.t(block["key"]),
            int(block.get("chunks", 10)),
            float(block.get("delay", CHUNK_DELAY)),
        )

    def emit_code(self, block: dict[str, Any], message_id: str) -> None:
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {
                    "type": "code",
                    "language": block.get("language", "text"),
                    "filename": block.get("filename"),
                    "code": self.session.t(block["key"]),
                },
            },
        )

    def emit_preview(self, block: dict[str, Any], message_id: str) -> None:
        part: dict[str, Any] = {
            "type": "preview",
            "kind": block.get("preview", "markdown"),
            "title": self.session.t(block["titleKey"]) if block.get("titleKey") else None,
        }
        if block.get("key"):
            part["text"] = self.session.t(block["key"])
        for name in ("src", "poster", "altKey", "captionKey", "transcriptKey", "mime"):
            if name in block:
                value = block[name]
                part[name] = self.session.t(value) if name.endswith("Key") else value
        self.publish("part.added", {"messageId": message_id, "part": part})

    def emit_tool(self, block: dict[str, Any], message_id: str) -> None:
        ranks = {"viewer": 1, "analyst": 2, "admin": 3}
        required = block.get("requires")
        if required and ranks.get(self.session.role, 0) < ranks.get(required, 0):
            self.publish(
                "part.added",
                {
                    "messageId": message_id,
                    "part": {
                        "type": "permission",
                        "required": required,
                        "current": self.session.role,
                    },
                },
            )
            return
        call_id = f"call_{uuid.uuid4().hex[:8]}"
        needs_approval = bool(block.get("needsApproval"))
        self.publish(
            "tool.started",
            {
                "callId": call_id,
                "kind": block.get("tool", "tool"),
                "name": block["name"],
                "server": block.get("server"),
                "skill": block.get("skill"),
                "args": block.get("args", {}),
                "state": "awaiting-approval" if needs_approval else "running",
                "annotations": block.get("annotations", {"readOnlyHint": not needs_approval}),
            },
        )
        if needs_approval:
            decision = self.session.wait_decision(call_id)
            if decision != "approve":
                self.publish(
                    "tool.finished", {"callId": call_id, "state": "denied", "durationMs": 0}
                )
                return
            self.publish("tool.updated", {"callId": call_id, "state": "running"})
        duration = int(block.get("durationMs", 800))
        time.sleep(duration / 1000)
        self.publish(
            "tool.finished",
            {
                "callId": call_id,
                "state": "succeeded",
                "result": self.session.t(block["resultKey"]) if block.get("resultKey") else None,
                "durationMs": duration,
            },
        )

    def emit_elicitation(self, block: dict[str, Any], message_id: str) -> None:
        elicitation_id = f"el_{uuid.uuid4().hex[:8]}"
        mode = block.get("mode", "form")
        self.publish(
            "elicitation.request",
            {
                "messageId": message_id,
                "elicitationId": elicitation_id,
                "mode": mode,
                "message": self.session.t(block["messageKey"]),
                "schema": self.resolve_schema(block.get("schema", {})),
                "url": block.get("url"),
                "origin": block.get("origin"),
            },
        )
        answer = self.session.wait_answer(elicitation_id)
        self.publish(
            "elicitation.resolved",
            {"elicitationId": elicitation_id, "action": answer["action"]},
        )

    def resolve_schema(self, schema: dict[str, Any]) -> dict[str, Any]:
        resolved = json.loads(json.dumps(schema))
        for prop in resolved.get("properties", {}).values():
            if "titleKey" in prop:
                prop["title"] = self.session.t(prop.pop("titleKey"))
            if "descriptionKey" in prop:
                prop["description"] = self.session.t(prop.pop("descriptionKey"))
        return resolved

    def emit_artifact(self, block: dict[str, Any], message_id: str) -> None:
        title = self.session.t(block["titleKey"])
        content = self.session.t(block["contentKey"])
        version = self.session.add_artifact_version(
            block["id"],
            content,
            title,
            block.get("artifactKind", "code"),
            block.get("language"),
        )
        self.publish(
            "artifact.created",
            {
                "artifactId": block["id"],
                "title": title,
                "kind": block.get("artifactKind", "code"),
                "language": block.get("language"),
                "version": version,
                "content": content,
            },
        )
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {"type": "artifact", "artifactId": block["id"], "version": version},
            },
        )

    def emit_table(self, block: dict[str, Any], message_id: str) -> None:
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {
                    "type": "result-table",
                    "caption": self.session.t(block["captionKey"]),
                    "columns": [self.session.t(key) for key in block.get("columnKeys", [])],
                    "rows": block.get("rows", []),
                    "total": block.get("total", len(block.get("rows", []))),
                    "truncated": bool(block.get("truncated")),
                },
            },
        )

    def emit_receipt(self, block: dict[str, Any], message_id: str) -> None:
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {
                    "type": "receipt",
                    "executionId": block["executionId"],
                    "status": block.get("status", "succeeded"),
                    "rows": block.get("rows", 0),
                    "latencyMs": block.get("latencyMs", 0),
                },
            },
        )

    def emit_delegated(self, block: dict[str, Any], message_id: str) -> None:
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {
                    "type": "delegated-link",
                    "purpose": self.session.t(block["purposeKey"]),
                    "displayOrigin": block["origin"],
                    "url": block["url"],
                    "expiresIn": block.get("expiresIn", 300),
                },
            },
        )

    def emit_confirm(self, block: dict[str, Any], message_id: str) -> None:
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {
                    "type": "confirm",
                    "action": self.session.t(block["actionKey"]),
                    "target": block["target"],
                    "scope": block.get("scope"),
                    "permission": (
                        self.session.t(block["permissionKey"])
                        if block.get("permissionKey")
                        else None
                    ),
                },
            },
        )

    def emit_clarify(self, block: dict[str, Any], message_id: str) -> None:
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {
                    "type": "clarify",
                    "question": self.session.t(block["questionKey"]),
                    "options": [
                        {"value": option["value"], "label": self.session.t(option["labelKey"])}
                        for option in block.get("options", [])
                    ],
                    "multiple": bool(block.get("multiple")),
                },
            },
        )

    def emit_error(self, block: dict[str, Any], message_id: str) -> None:
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {
                    "type": "error",
                    "code": block.get("code", "demo_error"),
                    "message": self.session.t(block["messageKey"]),
                    "retryable": bool(block.get("retryable", True)),
                },
            },
        )


class ChatBackend:
    """The HTTP surface of the chat demo, called from the demo handler."""

    def __init__(self) -> None:
        self.store = ChatStore()

    # ---- helpers ------------------------------------------------------------
    @staticmethod
    def send_json(handler: Any, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        handler.send_response(status)
        handler.send_header("Content-Type", "application/json; charset=utf-8")
        handler.send_header("Content-Length", str(len(body)))
        handler.send_header("Cache-Control", "no-store")
        handler.end_headers()
        handler.wfile.write(body)

    @staticmethod
    def read_json(handler: Any) -> dict[str, Any] | None:
        length = int(handler.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > MAX_BODY:
            return None
        try:
            payload = json.loads(handler.rfile.read(length) or b"{}")
        except (ValueError, UnicodeDecodeError):
            return None
        return payload if isinstance(payload, dict) else None

    def snapshot(self, session: ChatSession) -> dict[str, Any]:
        return {
            "sessionId": session.id,
            "scenario": session.scenario,
            "language": session.language,
            "role": session.role,
            "turn": session.turn,
            "running": session.running,
            "artifacts": [
                {
                    "id": artifact["id"],
                    "title": artifact["title"],
                    "kind": artifact["kind"],
                    "language": artifact["language"],
                    "versions": [version["version"] for version in artifact["versions"]],
                    "latest": artifact["versions"][-1]["content"] if artifact["versions"] else "",
                }
                for artifact in session.artifacts.values()
            ],
        }

    # ---- routes -------------------------------------------------------------
    def handle_post(self, handler: Any, path: str, payload: dict[str, Any]) -> None:
        parts = [part for part in path.split("/") if part]
        # chat/api/sessions...
        if parts[:3] != ["chat", "api", "sessions"]:
            self.send_json(handler, 404, {"error": "not_found"})
            return
        if len(parts) == 3:
            self.create_session(handler, payload)
            return
        session = self.store.get(parts[3])
        if session is None:
            self.send_json(handler, 404, {"error": "unknown_session"})
            return
        rest = parts[4:]
        if rest == ["messages"]:
            self.send_message(handler, session, payload)
        elif rest == ["cancel"]:
            session.cancel()
            self.send_json(handler, 200, {"status": "cancelling"})
        elif rest == ["reset"]:
            self.store.reset(session.id)
            self.send_json(handler, 200, {"status": "reset"})
        elif rest == ["role"]:
            session.role = str(payload.get("role", session.role))
            self.send_json(handler, 200, {"role": session.role})
        elif rest == ["language"]:
            session.language = str(payload.get("lang", session.language))
            session.catalog = Catalog(session.language)
            self.send_json(handler, 200, {"language": session.language})
        elif len(rest) == 2 and rest[0] == "tool-calls":
            session.decide(rest[1], str(payload.get("decision", "deny")))
            self.send_json(handler, 200, {"status": "recorded"})
        elif len(rest) == 2 and rest[0] == "elicitations":
            content = payload.get("content")
            session.answer(
                rest[1],
                str(payload.get("action", "cancel")),
                content if isinstance(content, dict) else {},
            )
            self.send_json(handler, 200, {"status": "recorded"})
        elif len(rest) == 2 and rest[0] == "artifacts":
            self.update_artifact(handler, session, rest[1], payload)
        else:
            self.send_json(handler, 404, {"error": "not_found"})

    def handle_get(self, handler: Any, path: str) -> bool:
        parts = [part for part in path.split("/") if part]
        if parts[:3] != ["chat", "api", "sessions"] or len(parts) < 4:
            return False
        session = self.store.get(parts[3])
        if session is None:
            self.send_json(handler, 404, {"error": "unknown_session"})
            return True
        rest = parts[4:]
        if rest == ["events"]:
            self.stream_events(handler, session)
        elif rest == []:
            self.send_json(handler, 200, self.snapshot(session))
        elif len(rest) == 4 and rest[0] == "artifacts" and rest[2] == "versions":
            self.send_artifact_version(handler, session, rest[1], rest[3])
        else:
            self.send_json(handler, 404, {"error": "not_found"})
        return True

    # ---- session actions ----------------------------------------------------
    def create_session(self, handler: Any, payload: dict[str, Any]) -> None:
        scenario = str(payload.get("scenario", "console"))
        language = str(payload.get("lang", FALLBACK))
        role = str(payload.get("role", "analyst"))
        session = self.store.create(scenario, language, role)
        self.send_json(handler, 201, self.snapshot(session))

    def send_message(self, handler: Any, session: ChatSession, payload: dict[str, Any]) -> None:
        text = str(payload.get("text", ""))[:4000]
        references = payload.get("references", [])
        if not isinstance(references, list):
            references = []
        script = self.store.script(session.scenario)
        agent = ScriptedAgent(session, script)
        if not agent.start(text, references):
            self.send_json(handler, 409, {"error": "run_in_progress"})
            return
        self.send_json(handler, 202, {"status": "started"})

    def update_artifact(
        self, handler: Any, session: ChatSession, artifact_id: str, payload: dict[str, Any]
    ) -> None:
        content = str(payload.get("content", ""))
        base = payload.get("baseVersion")
        base_version = (
            int(base) if isinstance(base, (int, float, str)) and str(base).isdigit() else None
        )
        artifact = session.artifacts.get(artifact_id)
        title = artifact["title"] if artifact else artifact_id
        kind = artifact["kind"] if artifact else "code"
        language = artifact["language"] if artifact else None
        version = session.add_artifact_version(
            artifact_id, content, title, kind, language, base_version=base_version
        )
        if version is None:
            self.send_json(
                handler,
                409,
                {
                    "error": "version_conflict",
                    "latest": len(artifact["versions"]) if artifact else 0,
                },
            )
            return
        session.publish(
            "artifact.updated",
            {"artifactId": artifact_id, "version": version, "change": "edited", "content": content},
        )
        self.send_json(handler, 200, {"version": version})

    def send_artifact_version(
        self, handler: Any, session: ChatSession, artifact_id: str, version: str
    ) -> None:
        artifact = session.artifacts.get(artifact_id)
        if artifact is None:
            self.send_json(handler, 404, {"error": "unknown_artifact"})
            return
        number = int(version) if version.isdigit() else 0
        entry = next((item for item in artifact["versions"] if item["version"] == number), None)
        if entry is None:
            self.send_json(handler, 404, {"error": "unknown_version"})
            return
        self.send_json(
            handler,
            200,
            {"artifactId": artifact_id, "version": number, "content": entry["content"]},
        )

    # ---- SSE ----------------------------------------------------------------
    def stream_events(self, handler: Any, session: ChatSession) -> None:
        last = handler.headers.get("Last-Event-ID")
        last_id = int(last) if last and last.isdigit() else 0
        handler.send_response(200)
        handler.send_header("Content-Type", "text/event-stream; charset=utf-8")
        handler.send_header("Cache-Control", "no-cache")
        handler.send_header("X-Accel-Buffering", "no")
        handler.end_headers()
        try:
            handler.wfile.write(b"retry: 2000\n\n")
            handler.wfile.flush()
            while True:
                events = session.wait_for_events(last_id, timeout=1.0)
                if not events:
                    handler.wfile.write(b": heartbeat\n\n")
                    handler.wfile.flush()
                    continue
                for event in events:
                    handler.wfile.write(event.encode().encode("utf-8"))
                    last_id = event.seq
                handler.wfile.flush()
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError, OSError):
            return
