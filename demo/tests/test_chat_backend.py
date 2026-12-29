# tests/test_chat_backend.py

"""The chat demo's protocol engine: scripted rounds, approvals, elicitations.

The content checks are the important half: the script only names keys, so a
typo in a key must fail here rather than render as a key in the browser.
"""

from __future__ import annotations

import http.client
import json
import threading
import time
from pathlib import Path

import chat_backend
from chat_backend import ChatBackend, ChatEvent, ChatStore, ScriptedAgent
from server import DemoServer

DEMO = Path(__file__).resolve().parents[1]
SCRIPT = DEMO / "chat-script.json"
CHAT_LOCALES = DEMO / "chat" / "locales"
GALLERY_LOCALES = DEMO / "locales"
ENGLISH = json.loads((CHAT_LOCALES / "en.json").read_text(encoding="utf-8"))


class ChatProbe:
    """Helpers for driving a scripted session in tests."""

    @staticmethod
    def prompt(key: str) -> str:
        return ENGLISH[key]

    @staticmethod
    def run_turn(
        store: ChatStore, scenario: str = "console", prompt: str = "chatdemo.user.merge"
    ) -> tuple:
        session = store.create(scenario, "en", "analyst")
        agent = ScriptedAgent(session, store.script(scenario))
        agent.run(ChatProbe.prompt(prompt), [])
        return session, session.events_after(0)

    @staticmethod
    def wait_for(session, name: str, predicate=lambda data: True, timeout: float = 5.0):
        deadline = time.time() + timeout
        while time.time() < deadline:
            for event in session.events_after(0):
                if event.name == name and predicate(event.data):
                    return event
            time.sleep(0.02)
        raise AssertionError(f"timed out waiting for {name}")

    @staticmethod
    def keys(node) -> list[str]:
        found: list[str] = []
        if isinstance(node, dict):
            for key, value in node.items():
                if key == "followUps" and isinstance(value, list):
                    found.extend(ChatProbe.keys(value))
                elif key == "promptKeys" and isinstance(value, list):
                    found.extend(str(item) for item in value)
                elif key.endswith("Key") and isinstance(value, str):
                    found.append(value)
                elif key.endswith("Keys") and isinstance(value, list):
                    found.extend(str(item) for item in value)
                else:
                    found.extend(ChatProbe.keys(value))
        elif isinstance(node, list):
            for item in node:
                found.extend(ChatProbe.keys(item))
        return found


def test_console_round_streams_thinking_and_both_tool_states() -> None:
    session, events = ChatProbe.run_turn(ChatStore())
    names = [event.name for event in events]
    assert "thinking.delta" in names
    assert "content.delta" in names
    assert events[-1].name == "done"
    states = {event.data["state"] for event in events if event.name == "tool.finished"}
    assert states == {"succeeded", "failed"}
    follow = [
        event.data["part"]
        for event in events
        if event.name == "part.added" and event.data["part"].get("type") == "follow-ups"
    ]
    assert follow and follow[-1]["suggestions"]


def test_unknown_prompt_answers_with_the_fallback() -> None:
    store = ChatStore()
    session = store.create("console", "en", "analyst")
    agent = ScriptedAgent(session, store.script("console"))
    agent.run("something that is not scripted", [])
    events = session.events_after(0)
    text = "".join(event.data["delta"] for event in events if event.name == "content.delta")
    assert text == ENGLISH["chatdemo.answer.unknown"]
    suggestions = [
        event.data["part"]["suggestions"]
        for event in events
        if event.name == "part.added" and event.data["part"].get("type") == "follow-ups"
    ]
    assert suggestions
    prompts = [item["prompt"] for item in suggestions[-1]]
    assert ENGLISH["chatdemo.user.merge"] in prompts


def test_a_round_saves_the_artifact() -> None:
    session = ChatStore().create("console", "en", "analyst")
    agent = ScriptedAgent(session, ChatStore().script("console"))
    agent.run(ChatProbe.prompt("chatdemo.user.artifact"), [])
    assert session.artifacts["merge"]["versions"][0]["content"]


def _drive_settings(decision: str) -> tuple:
    store = ChatStore()
    session = store.create("console", "en", "analyst")
    agent = ScriptedAgent(session, store.script("console"))
    prompt = ChatProbe.prompt("chatdemo.user.settings")
    thread = threading.Thread(target=agent.run, args=(prompt, []))
    thread.start()
    try:
        request = ChatProbe.wait_for(session, "elicitation.request")
        session.answer(request.data["elicitationId"], "accept", {"connection": "analytics-prod"})
        pending = ChatProbe.wait_for(
            session, "tool.started", lambda data: data.get("state") == "awaiting-approval"
        )
        session.decide(pending.data["callId"], decision)
    finally:
        thread.join(15)
    assert not thread.is_alive()
    return session


def test_tool_approval_round_trip() -> None:
    session = _drive_settings("approve")
    resolved = [event for event in session.events_after(0) if event.name == "elicitation.resolved"]
    assert resolved[-1].data["action"] == "accept"
    finished = [event for event in session.events_after(0) if event.name == "tool.finished"]
    assert finished[-1].data["state"] == "succeeded"


def test_denied_tool_stops_the_call() -> None:
    session = _drive_settings("deny")
    finished = [event for event in session.events_after(0) if event.name == "tool.finished"]
    assert finished[-1].data["state"] == "denied"


def test_artifact_versions_reject_a_stale_base() -> None:
    session = ChatStore().create("console", "en", "analyst")
    assert session.add_artifact_version("demo", "one", "Demo") == 1
    assert session.add_artifact_version("demo", "two", "Demo", base_version=1) == 2
    assert session.add_artifact_version("demo", "stale", "Demo", base_version=1) is None


def test_events_resume_after_a_sequence_number() -> None:
    session, events = ChatProbe.run_turn(ChatStore())
    later = session.events_after(events[0].seq)
    assert len(later) == len(events) - 1
    encoded = ChatEvent(7, "content.delta", {"delta": "x"}).encode()
    assert "id: 1-7" in encoded
    assert "event: content.delta" in encoded
    assert 'data: {"delta": "x"}' in encoded


def test_context_budget_grows_with_the_conversation() -> None:
    store = ChatStore()
    session = store.create("console", "en", "analyst")
    before = session.context_payload()
    assert [category["id"] for category in before["categories"]] == [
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
    ]
    assert before["used"] > 0 and before["percent"] > 0
    agent = ScriptedAgent(session, store.script("console"))
    agent.run(ChatProbe.prompt("chatdemo.user.merge"), [])
    after = session.context_payload()
    assert after["used"] > before["used"]
    assert after["percent"] > before["percent"]
    assert len(after["history"]) >= 2
    assert after["history"][-1] == after["used"]
    assert 0 < after["cacheHitRate"] <= 1


def test_conversations_report_running_sessions() -> None:
    store = ChatStore()
    quiet = store.create("console", "en", "analyst", "release")
    busy = store.create("console", "en", "analyst", "copilot")
    states = {entry["id"]: entry["running"] for entry in store.conversations()}
    assert states == {"release": False, "copilot": False}
    busy.begin_run()
    try:
        states = {entry["id"]: entry["running"] for entry in store.conversations()}
        assert states == {"release": False, "copilot": True}
    finally:
        busy.end_run()
    assert quiet.running is False


def test_reset_switches_the_conversation() -> None:
    store = ChatStore()
    session = store.create("console", "en", "analyst")
    fresh = store.reset(session.id, "release")
    assert fresh is not None
    assert fresh.conversation == "release"
    assert session.closed


def test_every_script_key_exists_in_a_catalogue() -> None:
    script = json.loads(SCRIPT.read_text(encoding="utf-8"))
    catalog = dict(ENGLISH)
    catalog.update(json.loads((GALLERY_LOCALES / "en.json").read_text(encoding="utf-8")))
    missing = sorted({key for key in ChatProbe.keys(script) if key not in catalog})
    assert missing == []


def test_chat_catalogues_keep_the_source_order() -> None:
    source = list(ENGLISH)
    files = sorted(CHAT_LOCALES.glob("*.json"))
    assert len(files) == 24
    for path in files:
        assert list(json.loads(path.read_text(encoding="utf-8"))) == source, path.name


class SseReader:
    """Reads one SSE event block at a time from the chunked response."""

    def __init__(self, response) -> None:
        self.response = response

    def event(self) -> dict[str, str]:
        fields: dict[str, str] = {}
        while True:
            raw = self.response.readline()
            if not raw:
                raise AssertionError("the stream ended before the next event")
            line = raw.decode("utf-8").rstrip("\r\n")
            if not line:
                if fields:
                    return fields
                continue
            name, _, value = line.partition(":")
            if not name:
                continue
            fields[name] = value[1:] if value.startswith(" ") else value

    def named(self, name: str) -> dict[str, str]:
        while True:
            event = self.event()
            if event.get("event") == name:
                return event


class StreamProbe:
    """A scripted SSE client speaking to the real demo server."""

    def __init__(self, server: DemoServer) -> None:
        self.server = server
        self.host, self.port = server.server_address[:2]

    def request(self, method: str, path: str, payload=None, headers=None):
        connection = http.client.HTTPConnection(self.host, self.port, timeout=10)
        body = json.dumps(payload).encode() if payload is not None else None
        merged = {"Accept": "application/json"}
        if body is not None:
            merged["Content-Type"] = "application/json"
        merged.update(headers or {})
        try:
            connection.request(method, path, body=body, headers=merged)
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            connection.close()

    def create(self) -> dict:
        status, body = self.request(
            "POST", "/chat/api/sessions", {"scenario": "console", "lang": "en"}
        )
        assert status == 201
        return json.loads(body)

    def open(self, session_id: str, last_event_id: str | None = None):
        connection = http.client.HTTPConnection(self.host, self.port, timeout=10)
        headers = {"Accept": "text/event-stream"}
        if last_event_id:
            headers["Last-Event-ID"] = last_event_id
        connection.request(
            "GET", f"/chat/api/sessions/{session_id}/events", headers=headers
        )
        response = connection.getresponse()
        return connection, response, SseReader(response)


class ServerProbe:
    """Runs one demo server for a test and stops it afterwards."""

    def __init__(self) -> None:
        self.server = DemoServer.create("127.0.0.1", 0)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self) -> StreamProbe:
        self.thread.start()
        return StreamProbe(self.server)

    def __exit__(self, *exc_info) -> None:
        self.server.shutdown()
        self.server.server_close()


def test_event_ids_carry_the_generation() -> None:
    store = ChatStore()
    session = store.create("console", "en", "analyst")
    session.publish("ping", {})
    assert session.events_after(0)[0].id == "1-1"
    fresh = store.reset(session.id)
    assert fresh is not None
    assert fresh.generation == 2
    assert session.closed
    assert session.close_reason == "reset"
    fresh.publish("ping", {})
    assert fresh.events_after(0)[0].id == "2-1"


def test_parse_event_id_tolerates_legacy_and_garbage() -> None:
    assert ChatBackend.parse_event_id("3-17") == (3, 17)
    assert ChatBackend.parse_event_id("9") == (1, 9)
    assert ChatBackend.parse_event_id("junk") is None
    assert ChatBackend.parse_event_id(None) is None


def test_the_heartbeat_is_patient() -> None:
    assert chat_backend.HEARTBEAT_SECONDS >= 15


def test_pacing_comes_from_the_script() -> None:
    store = ChatStore()
    script = json.loads(SCRIPT.read_text(encoding="utf-8"))
    assert store.pacing.chars_per_chunk == script["pacing"]["charsPerChunk"]
    assert store.pacing.chunk_delay_ms == script["pacing"]["chunkDelayMs"]
    assert store.create("console", "en", "analyst").pacing is store.pacing


def test_one_block_finishes_inside_the_stream_budget() -> None:
    pacing = ChatStore().pacing
    length = 10_000
    size = pacing.chunk_size(length, pacing.chars_per_chunk, pacing.chunk_delay)
    assert -(-length // size) * pacing.chunk_delay <= pacing.max_stream_seconds


def test_an_invalid_last_event_id_resyncs() -> None:
    session = ChatStore().create("console", "en", "analyst")
    backend = ChatBackend()
    requested = ChatBackend.parse_event_id("not-an-id")
    assert requested is None
    assert backend.replay_point(session, requested, True) == ("resync", "invalid")
    assert backend.replay_point(session, None, False) == ("replay", 0)


def test_stream_handshake_headers_and_close_on_reset(monkeypatch) -> None:
    monkeypatch.setattr(chat_backend, "HEARTBEAT_SECONDS", 0.05)
    with ServerProbe() as probe:
        session = probe.create()
        connection, response, reader = probe.open(session["sessionId"])
        try:
            assert response.getheader("Cache-Control") == "no-cache, no-transform"
            assert response.getheader("Content-Encoding") == "identity"
            assert response.getheader("Transfer-Encoding") == "chunked"
            ready = json.loads(reader.named("stream.ready")["data"])
            assert ready["protocolVersion"] == 1
            assert ready["sessionId"] == session["sessionId"]
            assert ready["generation"] == 1
            status, body = probe.request(
                "POST", f"/chat/api/sessions/{session['sessionId']}/reset", {}
            )
            assert status == 200
            assert json.loads(body)["generation"] == 2
            end = json.loads(reader.named("stream.end")["data"])
            assert end["reason"] == "reset"
        finally:
            connection.close()


def test_a_stale_last_event_id_resyncs(monkeypatch) -> None:
    monkeypatch.setattr(chat_backend, "HEARTBEAT_SECONDS", 0.05)
    with ServerProbe() as probe:
        session = probe.create()
        probe.request("POST", f"/chat/api/sessions/{session['sessionId']}/reset", {})
        connection, _, reader = probe.open(session["sessionId"], "1-0")
        try:
            reader.named("stream.ready")
            resync = json.loads(reader.named("resync")["data"])
            assert resync["reason"] == "generation"
            assert resync["generation"] == 2
            assert resync["lastEventId"] == "1-0"
            assert resync["snapshot"]["sessionId"] == session["sessionId"]
        finally:
            connection.close()


def test_a_gap_in_the_buffer_resyncs(monkeypatch) -> None:
    monkeypatch.setattr(chat_backend, "HEARTBEAT_SECONDS", 0.05)
    monkeypatch.setattr(chat_backend, "EVENT_BUFFER", 3)
    with ServerProbe() as probe:
        session = probe.create()
        live = probe.server.chat.store.get(session["sessionId"])
        for index in range(5):
            live.publish("ping", {"index": index})
        connection, _, reader = probe.open(session["sessionId"], "1-1")
        try:
            reader.named("stream.ready")
            resync = json.loads(reader.named("resync")["data"])
            assert resync["reason"] == "gap"
            assert resync["oldestEventId"] == "1-3"
        finally:
            connection.close()


def test_stream_ends_when_the_session_is_deleted(monkeypatch) -> None:
    monkeypatch.setattr(chat_backend, "HEARTBEAT_SECONDS", 0.05)
    with ServerProbe() as probe:
        session = probe.create()
        connection, _, reader = probe.open(session["sessionId"])
        try:
            reader.named("stream.ready")
            status, _ = probe.request(
                "DELETE", f"/chat/api/sessions/{session['sessionId']}"
            )
            assert status == 204
            end = json.loads(reader.named("stream.end")["data"])
            assert end["reason"] == "deleted"
        finally:
            connection.close()


def test_motion_preference_is_recorded() -> None:
    with ServerProbe() as probe:
        session = probe.create()
        path = f"/chat/api/sessions/{session['sessionId']}/motion"
        status, body = probe.request("POST", path, {"reduced": True})
        assert status == 200
        assert json.loads(body) == {"reduced": True}


def test_the_backend_imports_no_web_framework() -> None:
    text = (DEMO / "chat_backend.py").read_text(encoding="utf-8")
    for forbidden in ("fastapi", "flask", "jinja2"):
        assert forbidden not in text
    assert "\r\n" not in text
