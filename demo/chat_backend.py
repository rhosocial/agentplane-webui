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
from datetime import datetime, timezone
from math import ceil
from pathlib import Path
from typing import Any, ClassVar

ROOT = Path(__file__).resolve().parents[1]
SCRIPT_PATH = ROOT / "demo" / "chat-script.json"
LOCALES = ROOT / "demo" / "chat" / "locales"
FALLBACK = "zh-CN"
MAX_BODY = 1_000_000
EVENT_BUFFER = 2_000
PROTOCOL_VERSION = 1
RETRY_MS = 2_000
HEARTBEAT_SECONDS = 15.0
CONTEXT_WINDOW = 128_000


@dataclass(frozen=True)
class ChatEvent:
    """One server-sent event with a resume id.

    The id is ``<generation>-<seq>``: the sequence is monotonic within one
    generation of a session, and a reset starts the next generation. A client
    that reconnects with an id from an older generation is resynced instead of
    having its stale id mask the new events.
    """

    seq: int
    name: str
    data: dict[str, Any]
    generation: int = 1

    @property
    def id(self) -> str:
        return f"{self.generation}-{self.seq}"

    def encode(self) -> str:
        payload = json.dumps(self.data, ensure_ascii=False)
        return f"id: {self.id}\nevent: {self.name}\ndata: {payload}\n\n"


@dataclass(frozen=True)
class Pacing:
    """How fast the scripted agent streams, configured by the script.

    ``chat-script.json`` sets these under ``pacing``, so the demo's rhythm is
    data rather than code. A block always finishes inside ``max_stream_seconds``:
    longer text simply arrives in bigger chunks.
    """

    chars_per_chunk: int = 3
    chunk_delay_ms: int = 30
    thinking_chars_per_chunk: int = 2
    thinking_delay_ms: int = 40
    event_pause_ms: int = 120
    tool_pause_ms: int = 180
    tool_duration_ms: int = 1000
    #: The reaction period between the submit and the first real token; the
    #: client shows its working placeholder during it.
    first_token_delay_ms: int = 600
    max_stream_seconds: float = 12.0

    @classmethod
    def from_mapping(cls, values: dict[str, Any] | None) -> Pacing:
        default = cls()
        values = values or {}
        return cls(
            chars_per_chunk=max(1, int(values.get("charsPerChunk", default.chars_per_chunk))),
            chunk_delay_ms=max(0, int(values.get("chunkDelayMs", default.chunk_delay_ms))),
            thinking_chars_per_chunk=max(
                1, int(values.get("thinkingCharsPerChunk", default.thinking_chars_per_chunk))
            ),
            thinking_delay_ms=max(
                0, int(values.get("thinkingDelayMs", default.thinking_delay_ms))
            ),
            event_pause_ms=max(0, int(values.get("eventPauseMs", default.event_pause_ms))),
            tool_pause_ms=max(0, int(values.get("toolPauseMs", default.tool_pause_ms))),
            tool_duration_ms=max(
                0, int(values.get("toolDurationMs", default.tool_duration_ms))
            ),
            first_token_delay_ms=max(
                0, int(values.get("firstTokenDelayMs", default.first_token_delay_ms))
            ),
            max_stream_seconds=max(
                1.0, float(values.get("maxStreamSeconds", default.max_stream_seconds))
            ),
        )

    @property
    def chunk_delay(self) -> float:
        return self.chunk_delay_ms / 1000

    @property
    def thinking_delay(self) -> float:
        return self.thinking_delay_ms / 1000

    def chunk_size(self, length: int, chars_per_chunk: int, delay: float) -> int:
        """The chunk length that keeps one block inside ``max_stream_seconds``."""
        if delay <= 0:
            return max(1, length)
        budget = max(1, int(self.max_stream_seconds / delay))
        return max(chars_per_chunk, ceil(length / budget))


@dataclass
class ContextBudget:
    """The demo's token budget: no tokenizer, counts grow with the conversation.

    Config categories are the fixed cost of a session (system prompt, rules,
    tool catalogue, skills, MCP instructions). Conversation categories are
    charged by the scripted agent from the text it emits, at the usual rough
    ratio of four characters per token, so the numbers move with the content.
    """

    CONFIG: ClassVar[dict[str, int]] = {
        "system": 1_240,
        "rules": 980,
        "tools": 3_100,
        "skills": 760,
        "mcp": 540,
    }
    CATEGORIES: ClassVar[tuple[str, ...]] = (
        "system",
        "rules",
        "tools",
        "skills",
        "mcp",
        "messages",
        "thinking",
        "tool-outputs",
        "files",
        "images",
    )

    window: int = CONTEXT_WINDOW
    tokens: dict[str, int] = field(default_factory=lambda: dict(ContextBudget.CONFIG))
    history: list[int] = field(default_factory=list)

    def charge(self, category: str, text: str) -> None:
        """Charge one emitted text at four characters per token."""
        self.charge_tokens(category, max(1, len(text) // 4))

    def charge_tokens(self, category: str, count: int) -> None:
        self.tokens[category] = self.tokens.get(category, 0) + max(0, int(count))

    @property
    def config_total(self) -> int:
        return sum(self.tokens.get(category, 0) for category in self.CONFIG)

    @property
    def used(self) -> int:
        return sum(self.tokens.values())

    def record(self) -> None:
        """Keep the run's end total for the growth histogram."""
        used = self.used
        if not self.history or self.history[-1] != used:
            self.history.append(used)

    @staticmethod
    def cache_hit_rate(turn: int) -> float:
        """A plausible rate, not a measurement: it warms up over the turns."""
        return round(min(0.92, 0.15 + 0.22 * turn), 2)

    def payload(self, turn: int) -> dict[str, Any]:
        used = self.used
        history = [self.config_total, *self.history]
        if history[-1] != used:
            history.append(used)
        return {
            "window": self.window,
            "used": used,
            "percent": round(used / self.window * 100, 1) if self.window else 0.0,
            "cacheHitRate": self.cache_hit_rate(turn),
            "categories": [
                {
                    "id": category,
                    "group": "config" if category in self.CONFIG else "conversation",
                    "tokens": self.tokens.get(category, 0),
                }
                for category in self.CATEGORIES
            ],
            "history": history,
        }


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

    @staticmethod
    def normalize(text: str) -> str:
        """Collapse whitespace and case so typed and chipped prompts match."""
        return " ".join(str(text).split()).casefold()

    def matches(self, key: str, text: str) -> bool:
        return self.normalize(self.get(key)) == self.normalize(text)


@dataclass
class ChatSession:
    """State of one conversation: events, artifacts, pending requests."""

    id: str
    scenario: str
    language: str
    role: str
    catalog: Catalog
    conversation: str = "console"
    pacing: Pacing = field(default_factory=Pacing)
    context: ContextBudget = field(default_factory=ContextBudget)
    reduced_motion: bool = False
    generation: int = 1
    turn: int = 0
    artifacts: dict[str, dict[str, Any]] = field(default_factory=dict)
    _condition: threading.Condition = field(default_factory=threading.Condition)
    _events: list[ChatEvent] = field(default_factory=list)
    _seq: int = 0
    _running: bool = False
    _cancelled: bool = False
    _closed: bool = False
    _close_reason: str = ""
    _decision: dict[str, str] | None = None
    _answer: dict[str, Any] | None = None

    def t(self, key: str) -> str:
        return self.catalog.get(key)

    def context_payload(self) -> dict[str, Any]:
        return self.context.payload(self.turn)

    # ---- events -------------------------------------------------------------
    def publish(self, name: str, data: dict[str, Any]) -> ChatEvent:
        with self._condition:
            self._seq += 1
            event = ChatEvent(self._seq, name, data, self.generation)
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
            self.context.record()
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

    # ---- lifecycle ----------------------------------------------------------
    def close(self, reason: str = "closed") -> None:
        """End the stream: no new events, and every reader wakes up."""
        with self._condition:
            self._closed = True
            self._close_reason = reason or "closed"
            self._condition.notify_all()

    @property
    def closed(self) -> bool:
        with self._condition:
            return self._closed

    @property
    def close_reason(self) -> str:
        with self._condition:
            return self._close_reason

    def oldest_seq(self) -> int:
        with self._condition:
            return self._events[0].seq if self._events else 0

    def latest_seq(self) -> int:
        with self._condition:
            return self._events[-1].seq if self._events else 0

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
        self._pacing = Pacing.from_mapping(self._scripts.get("pacing"))

    @property
    def pacing(self) -> Pacing:
        return self._pacing

    def script(self, scenario: str) -> dict[str, Any]:
        scenarios = self._scripts.get("scenarios", {})
        return scenarios.get(scenario, {})

    def scenarios(self) -> dict[str, Any]:
        return self._scripts.get("scenarios", {})

    def create(
        self, scenario: str, language: str, role: str, conversation: str = "console"
    ) -> ChatSession:
        session = ChatSession(
            id=uuid.uuid4().hex,
            scenario=scenario,
            language=language,
            role=role,
            catalog=Catalog(language),
            conversation=conversation,
            pacing=self._pacing,
        )
        with self._lock:
            self._sessions[session.id] = session
        return session

    def get(self, session_id: str) -> ChatSession | None:
        with self._lock:
            return self._sessions.get(session_id)

    def conversations(self) -> list[dict[str, Any]]:
        """Every rail conversation with whether one of its sessions runs.

        The rail is a static list in the page; the state is aggregated from
        the live sessions, so it also reflects a run started in another tab.
        """
        with self._lock:
            sessions = list(self._sessions.values())
        states: dict[str, dict[str, Any]] = {}
        for session in sessions:
            state = states.setdefault(
                session.conversation,
                {"id": session.conversation, "running": False, "sessions": 0},
            )
            state["sessions"] += 1
            if session.running:
                state["running"] = True
        return list(states.values())

    def reset(self, session_id: str, conversation: str | None = None) -> ChatSession | None:
        """Start the next generation under the same id and end the old stream."""
        with self._lock:
            old = self._sessions.get(session_id)
            if old is None:
                return None
            old.cancel()
            old.close("reset")
            session = ChatSession(
                id=old.id,
                scenario=old.scenario,
                language=old.language,
                role=old.role,
                catalog=old.catalog,
                conversation=conversation or old.conversation,
                pacing=old.pacing,
                reduced_motion=old.reduced_motion,
                generation=old.generation + 1,
            )
            self._sessions[session_id] = session
            return session

    def remove(self, session_id: str) -> ChatSession | None:
        """Forget a session and end its stream."""
        with self._lock:
            session = self._sessions.pop(session_id, None)
        if session is not None:
            session.cancel()
            session.close("deleted")
        return session


class ScriptedAgent:
    """Replays a scripted turn, pausing for approvals and elicitations.

    A scenario either lists ``turns`` replayed in order, or ``rounds`` keyed by
    the prompt text: a round runs when the incoming message matches one of its
    ``promptKeys`` in the session's catalogue, and anything else gets the
    scenario's ``fallback`` round.
    """

    DEFAULT_USAGE = {
        "inputTokens": 812,
        "outputTokens": 356,
        "cost": 0.0042,
        "firstTokenMs": 420,
        "durationMs": 8400,
    }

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
            "followups": self.emit_followups,
        }

    # ---- entry --------------------------------------------------------------
    def start(self, text: str, references: list[dict[str, Any]]) -> bool:
        if not self.session.begin_run():
            return False
        submitted = time.monotonic()
        thread = threading.Thread(
            target=self.run,
            args=(text, references, submitted),
            daemon=True,
            name=f"agent-{self.session.id}",
        )
        thread.start()
        return True

    def select(self, text: str) -> dict[str, Any]:
        """The round for this prompt, or the fallback when nothing matches."""
        rounds = self.script.get("rounds")
        if rounds:
            for round_ in rounds:
                keys = round_.get("promptKeys", [])
                if any(self.session.catalog.matches(key, text) for key in keys):
                    return round_
            return self.script.get("fallback", {})
        turns = self.script.get("turns", [])
        return turns[min(self.session.turn, len(turns) - 1)] if turns else {}

    def run(
        self,
        text: str,
        references: list[dict[str, Any]],
        submitted: float | None = None,
    ) -> None:
        session = self.session
        run_id = f"run_{uuid.uuid4().hex[:8]}"
        submitted = time.monotonic() if submitted is None else submitted
        first_token_ms: int | None = None
        try:
            turn = self.select(text)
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
            self.account("messages", text)
            message_id = f"asst_{uuid.uuid4().hex[:8]}"
            self.publish("message.started", {"messageId": message_id, "role": "assistant"})
            blocks = turn.get("blocks", [])
            if blocks:
                self.pause_first_token()
            for position, block in enumerate(blocks):
                if session.cancelled:
                    break
                emitter = self._emitters.get(block.get("kind", ""))
                if emitter is not None:
                    # The first emitted part ends the reaction period: the
                    # figure counts from the submit, not from the placeholder.
                    if first_token_ms is None:
                        first_token_ms = int((time.monotonic() - submitted) * 1000)
                    emitter(block, message_id)
                    if position < len(blocks) - 1:
                        self.pause(block)
            if turn.get("followUps") and not session.cancelled:
                self.emit_followups(turn, message_id)
            usage = {**self.DEFAULT_USAGE, **turn.get("metrics", {})}
            if first_token_ms is not None:
                usage["firstTokenMs"] = first_token_ms
            self.publish(
                "message.finished",
                {
                    "messageId": message_id,
                    "usage": usage,
                    "stopReason": "cancelled" if session.cancelled else "end_turn",
                },
            )
            session.context.record()
            self.publish("context.updated", session.context_payload())
            self.publish("done", {"runId": run_id})
        finally:
            session.end_run()

    def publish(self, name: str, data: dict[str, Any]) -> None:
        self.session.publish(name, data)

    def account(self, category: str, text: str) -> None:
        """Charge emitted text to the demo budget and publish the new total."""
        self.session.context.charge(category, text)
        self.publish("context.updated", self.session.context_payload())

    def pause_first_token(self) -> None:
        """Hold the assistant slot empty for the configured reaction period."""
        if self.session.cancelled or self.session.reduced_motion:
            return
        milliseconds = self.session.pacing.first_token_delay_ms
        if milliseconds > 0:
            time.sleep(milliseconds / 1000)

    def pause(self, block: dict[str, Any]) -> None:
        """A short beat between parts so the stream reads in order."""
        if self.session.cancelled or self.session.reduced_motion:
            return
        pacing = self.session.pacing
        milliseconds = (
            pacing.tool_pause_ms if block.get("kind") == "tool" else pacing.event_pause_ms
        )
        if milliseconds > 0:
            time.sleep(milliseconds / 1000)

    def stream_text(
        self, name: str, message_id: str, text: str, chars_per_chunk: int, delay: float
    ) -> None:
        """Publish ``text`` in small chunks, or all at once for reduced motion."""
        if not text:
            return
        if self.session.reduced_motion or delay <= 0:
            self.publish(name, {"messageId": message_id, "delta": text})
            return
        size = self.session.pacing.chunk_size(len(text), chars_per_chunk, delay)
        for index in range(0, len(text), size):
            if self.session.cancelled:
                return
            self.publish(name, {"messageId": message_id, "delta": text[index : index + size]})
            if index + size < len(text):
                time.sleep(delay)

    # ---- emitters -----------------------------------------------------------
    def emit_thinking(self, block: dict[str, Any], message_id: str) -> None:
        pacing = self.session.pacing
        text = self.session.t(block["key"])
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
            text,
            pacing.thinking_chars_per_chunk,
            pacing.thinking_delay,
        )
        self.account("thinking", text)
        self.publish(
            "part.updated",
            {
                "messageId": message_id,
                "part": {"type": "thinking", "state": "done", "durationMs": 2400},
            },
        )

    def emit_text(self, block: dict[str, Any], message_id: str) -> None:
        pacing = self.session.pacing
        text = self.session.t(block["key"])
        self.publish(
            "part.added", {"messageId": message_id, "part": {"type": "text", "markdown": ""}}
        )
        self.stream_text(
            "content.delta",
            message_id,
            text,
            pacing.chars_per_chunk,
            pacing.chunk_delay,
        )
        self.account("messages", text)

    def emit_code(self, block: dict[str, Any], message_id: str) -> None:
        code = self.session.t(block["key"])
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {
                    "type": "code",
                    "language": block.get("language", "text"),
                    "filename": block.get("filename"),
                    "code": code,
                },
            },
        )
        self.account("messages", code)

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
        if part["kind"] == "image" and part.get("src"):
            self.session.context.charge_tokens("images", 780)
            self.publish("context.updated", self.session.context_payload())
        elif part.get("text"):
            self.account("messages", part["text"])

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
        duration = int(block.get("durationMs", self.session.pacing.tool_duration_ms))
        time.sleep(duration / 1000)
        result = self.session.t(block["resultKey"]) if block.get("resultKey") else None
        self.publish(
            "tool.finished",
            {
                "callId": call_id,
                "state": str(block.get("state", "succeeded")),
                "result": result,
                "durationMs": duration,
            },
        )
        if result:
            self.account("tool-outputs", result)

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
        self.account("files", content)

    def emit_table(self, block: dict[str, Any], message_id: str) -> None:
        caption = self.session.t(block["captionKey"])
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {
                    "type": "result-table",
                    "caption": caption,
                    "columns": [self.session.t(key) for key in block.get("columnKeys", [])],
                    "rows": block.get("rows", []),
                    "total": block.get("total", len(block.get("rows", []))),
                    "truncated": bool(block.get("truncated")),
                },
            },
        )
        self.account("tool-outputs", caption + json.dumps(block.get("rows", [])))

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
        message = self.session.t(block["messageKey"])
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {
                    "type": "error",
                    "code": block.get("code", "demo_error"),
                    "message": message,
                    "retryable": bool(block.get("retryable", True)),
                },
            },
        )
        self.account("messages", message)

    def suggestion(self, entry: str | dict[str, Any]) -> dict[str, str]:
        """One follow-up: a short chip label and the prompt it sends."""
        if isinstance(entry, dict):
            prompt_key = str(entry.get("promptKey", ""))
            label_key = str(entry.get("labelKey", prompt_key))
        else:
            prompt_key = str(entry)
            label_key = prompt_key
        return {"label": self.session.t(label_key), "prompt": self.session.t(prompt_key)}

    def emit_followups(self, block: dict[str, Any], message_id: str) -> None:
        entries = block.get("keys") or block.get("followUps") or []
        self.publish(
            "part.added",
            {
                "messageId": message_id,
                "part": {
                    "type": "follow-ups",
                    "suggestions": [self.suggestion(entry) for entry in entries],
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
    def send_empty(handler: Any, status: int) -> None:
        handler.send_response(status)
        handler.send_header("Cache-Control", "no-store")
        handler.end_headers()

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
            "generation": session.generation,
            "scenario": session.scenario,
            "language": session.language,
            "role": session.role,
            "conversation": session.conversation,
            "turn": session.turn,
            "running": session.running,
            "context": session.context_payload(),
            "presets": self.store.script(session.scenario).get("presets", []),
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
            fresh = self.store.reset(session.id, payload.get("conversation"))
            self.send_json(
                handler,
                200,
                {
                    "status": "reset",
                    "generation": fresh.generation if fresh else None,
                    "conversation": fresh.conversation if fresh else None,
                    "context": fresh.context_payload() if fresh else None,
                },
            )
        elif rest == ["role"]:
            session.role = str(payload.get("role", session.role))
            self.send_json(handler, 200, {"role": session.role})
        elif rest == ["motion"]:
            session.reduced_motion = bool(payload.get("reduced"))
            self.send_json(handler, 200, {"reduced": session.reduced_motion})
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
        if parts[:3] != ["chat", "api", "sessions"]:
            return False
        if len(parts) == 3:
            self.send_json(handler, 200, {"conversations": self.store.conversations()})
            return True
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

    def handle_delete(self, handler: Any, path: str) -> bool:
        parts = [part for part in path.split("/") if part]
        if parts[:3] != ["chat", "api", "sessions"] or len(parts) != 4:
            return False
        session = self.store.remove(parts[3])
        if session is None:
            self.send_json(handler, 404, {"error": "unknown_session"})
            return True
        self.send_empty(handler, 204)
        return True

    # ---- session actions ----------------------------------------------------
    def create_session(self, handler: Any, payload: dict[str, Any]) -> None:
        scenario = str(payload.get("scenario", "console"))
        language = str(payload.get("lang", FALLBACK))
        role = str(payload.get("role", "analyst"))
        conversation = str(payload.get("conversation", "console"))
        session = self.store.create(scenario, language, role, conversation)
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
    @staticmethod
    def event_block(name: str, data: dict[str, Any]) -> str:
        """A named event without an id: it never moves Last-Event-ID."""
        payload = json.dumps(data, ensure_ascii=False)
        return f"event: {name}\ndata: {payload}\n\n"

    @staticmethod
    def parse_event_id(value: str | None) -> tuple[int, int] | None:
        """Parse ``<generation>-<seq>``; a bare number is generation 1."""
        if not value:
            return None
        text = value.strip()
        if text.isdigit():
            return 1, int(text)
        generation, _, seq = text.partition("-")
        if generation.isdigit() and seq.isdigit():
            return int(generation), int(seq)
        return None

    @staticmethod
    def server_time() -> str:
        return datetime.now(timezone.utc).isoformat(timespec="seconds")

    def replay_point(
        self,
        session: ChatSession,
        requested: tuple[int, int] | None,
        present: bool = False,
    ) -> tuple[str, int | str]:
        """Where to resume, or why the client has to be resynced.

        A missing header is a fresh connection and replays what is buffered;
        a header that cannot be parsed is treated like an unknown id.
        """
        oldest = session.oldest_seq()
        latest = session.latest_seq()
        if requested is None:
            if present:
                return "resync", "invalid"
            return "replay", max(0, oldest - 1)
        generation, seq = requested
        if generation != session.generation:
            return "resync", "generation"
        if seq > latest:
            return "resync", "future"
        if oldest and seq < oldest - 1:
            return "resync", "gap"
        return "replay", seq

    def resync_payload(
        self, session: ChatSession, reason: str, requested: tuple[int, int] | None
    ) -> dict[str, Any]:
        oldest = session.oldest_seq()
        return {
            "protocolVersion": PROTOCOL_VERSION,
            "sessionId": session.id,
            "generation": session.generation,
            "serverTime": self.server_time(),
            "reason": reason,
            "lastEventId": f"{requested[0]}-{requested[1]}" if requested else None,
            "oldestEventId": f"{session.generation}-{oldest}" if oldest else None,
            "snapshot": self.snapshot(session),
        }

    def handshake(self, session: ChatSession) -> str:
        return self.event_block(
            "stream.ready",
            {
                "protocolVersion": PROTOCOL_VERSION,
                "sessionId": session.id,
                "generation": session.generation,
                "serverTime": self.server_time(),
                "heartbeatSeconds": HEARTBEAT_SECONDS,
            },
        )

    @staticmethod
    def write_chunk(handler: Any, payload: bytes) -> None:
        """One HTTP/1.1 chunked frame; an empty payload ends the body."""
        handler.wfile.write(f"{len(payload):X}\r\n".encode() + payload + b"\r\n")
        handler.wfile.flush()

    def stream_events(self, handler: Any, session: ChatSession) -> None:
        """Serve one session stream.

        ``done`` ends a run only; the connection stays open for the next run.
        ``stream.end`` ends the stream itself, after a reset or a delete.
        """
        raw_id = handler.headers.get("Last-Event-ID")
        requested = self.parse_event_id(raw_id)
        handler.send_response(200)
        handler.send_header("Content-Type", "text/event-stream; charset=utf-8")
        handler.send_header("Cache-Control", "no-cache, no-transform")
        handler.send_header("Content-Encoding", "identity")
        handler.send_header("X-Accel-Buffering", "no")
        handler.send_header("Transfer-Encoding", "chunked")
        handler.send_header("Connection", "keep-alive")
        handler.end_headers()
        try:
            self.write_chunk(handler, f"retry: {RETRY_MS}\n\n".encode())
            self.write_chunk(handler, self.handshake(session).encode())
            action, value = self.replay_point(session, requested, bool(raw_id))
            if action == "resync":
                payload = self.resync_payload(session, str(value), requested)
                self.write_chunk(handler, self.event_block("resync", payload).encode())
                last_id = max(0, session.oldest_seq() - 1)
            else:
                last_id = int(value)
            while True:
                events = session.wait_for_events(last_id, timeout=HEARTBEAT_SECONDS)
                for event in events:
                    self.write_chunk(handler, event.encode().encode("utf-8"))
                    last_id = event.seq
                if session.closed:
                    self.write_chunk(
                        handler,
                        self.event_block(
                            "stream.end",
                            {"reason": session.close_reason, "generation": session.generation},
                        ).encode(),
                    )
                    break
                if not events:
                    self.write_chunk(handler, b": heartbeat\n\n")
            self.write_chunk(handler, b"")
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError, OSError):
            return
