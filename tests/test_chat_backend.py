# tests/test_chat_backend.py

"""The chat demo's protocol engine: scripted turns, approvals, elicitations.

The content checks are the important half: the script only names keys, so a
typo in a key must fail here rather than render as a key in the browser.
"""

from __future__ import annotations

import json
import threading
import time
from pathlib import Path

from chat_backend import ChatEvent, ChatStore, ScriptedAgent

DEMO = Path(__file__).resolve().parents[1] / "demo"
SCRIPT = DEMO / "chat-script.json"
CHAT_LOCALES = DEMO / "chat" / "locales"
GALLERY_LOCALES = DEMO / "locales"


class ChatProbe:
    """Helpers for driving a scripted session in tests."""

    @staticmethod
    def run_turn(store: ChatStore, scenario: str = "console", language: str = "en") -> tuple:
        session = store.create(scenario, language, "analyst")
        agent = ScriptedAgent(session, store.script(scenario))
        agent.run("go", [])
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
                if key.endswith("Key") and isinstance(value, str):
                    found.append(value)
                else:
                    found.extend(ChatProbe.keys(value))
        elif isinstance(node, list):
            for item in node:
                found.extend(ChatProbe.keys(item))
        return found


def test_console_turn_streams_and_saves_the_artifact() -> None:
    session, events = ChatProbe.run_turn(ChatStore())
    names = [event.name for event in events]
    assert "thinking.delta" in names
    assert "content.delta" in names
    assert "artifact.created" in names
    assert events[-1].name == "done"
    assert session.artifacts["merge"]["versions"][0]["content"]


def test_tool_approval_round_trip() -> None:
    store = ChatStore()
    session = store.create("console", "en", "analyst")
    agent = ScriptedAgent(session, store.script("console"))
    agent.run("one", [])
    thread = threading.Thread(target=agent.run, args=("two", []))
    thread.start()
    try:
        request = ChatProbe.wait_for(session, "elicitation.request")
        session.answer(request.data["elicitationId"], "accept", {"connection": "analytics-prod"})
        pending = ChatProbe.wait_for(
            session, "tool.started", lambda data: data.get("state") == "awaiting-approval"
        )
        session.decide(pending.data["callId"], "approve")
    finally:
        thread.join(15)
    assert not thread.is_alive()
    resolved = [event for event in session.events_after(0) if event.name == "elicitation.resolved"]
    assert resolved[-1].data["action"] == "accept"
    finished = [event for event in session.events_after(0) if event.name == "tool.finished"]
    assert finished[-1].data["state"] == "succeeded"


def test_denied_tool_stops_the_call() -> None:
    store = ChatStore()
    session = store.create("console", "en", "analyst")
    agent = ScriptedAgent(session, store.script("console"))
    agent.run("one", [])
    thread = threading.Thread(target=agent.run, args=("two", []))
    thread.start()
    try:
        request = ChatProbe.wait_for(session, "elicitation.request")
        session.answer(request.data["elicitationId"], "decline", {})
        pending = ChatProbe.wait_for(
            session, "tool.started", lambda data: data.get("state") == "awaiting-approval"
        )
        session.decide(pending.data["callId"], "deny")
    finally:
        thread.join(15)
    finished = [event for event in session.events_after(0) if event.name == "tool.finished"]
    assert finished[-1].data["state"] == "denied"


def test_artifact_versions_reject_a_stale_base() -> None:
    session = ChatStore().create("console", "en", "analyst")
    assert session.add_artifact_version("demo", "one", "Demo") == 1
    assert session.add_artifact_version("demo", "two", "Demo", base_version=1) == 2
    assert session.add_artifact_version("demo", "stale", "Demo", base_version=1) is None


def test_events_resume_after_a_sequence_number() -> None:
    store = ChatStore()
    session, events = ChatProbe.run_turn(store)
    later = session.events_after(events[0].seq)
    assert len(later) == len(events) - 1
    encoded = ChatEvent(7, "content.delta", {"delta": "x"}).encode()
    assert "id: 7" in encoded
    assert "event: content.delta" in encoded
    assert 'data: {"delta": "x"}' in encoded


def test_every_script_key_exists_in_a_catalogue() -> None:
    script = json.loads(SCRIPT.read_text(encoding="utf-8"))
    catalog = json.loads((CHAT_LOCALES / "zh-CN.json").read_text(encoding="utf-8"))
    catalog.update(json.loads((GALLERY_LOCALES / "zh-CN.json").read_text(encoding="utf-8")))
    missing = sorted({key for key in ChatProbe.keys(script) if key not in catalog})
    assert missing == []


def test_chat_catalogues_keep_the_source_order() -> None:
    source = list(json.loads((CHAT_LOCALES / "zh-CN.json").read_text(encoding="utf-8")))
    english = list(json.loads((CHAT_LOCALES / "en.json").read_text(encoding="utf-8")))
    assert english == source


def test_the_backend_imports_no_web_framework() -> None:
    text = (DEMO / "chat_backend.py").read_text(encoding="utf-8")
    for forbidden in ("fastapi", "flask", "jinja2"):
        assert forbidden not in text
    assert "\r\n" not in text
