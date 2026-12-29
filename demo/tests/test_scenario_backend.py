# tests/test_scenario_backend.py

"""Per-scenario mock services: discovery, routing and the JSON helpers."""

from __future__ import annotations

import io
import json
from pathlib import Path

from scenario_backend import JsonResponse, ScenarioRegistry

BACKEND_SOURCE = """
# backend.py
from scenario_backend import JsonResponse, ScenarioBackend


class EchoBackend(ScenarioBackend):
    scenario = "echo"

    def handle_get(self, handler, path, query):
        JsonResponse.send(handler, 200, {"path": path, "q": query.get("q", [""])[0]})
        return True

    def handle_post(self, handler, path, payload):
        JsonResponse.send(handler, 201, {"path": path, "value": payload.get("value")})
        return True
"""


class FakeHandler:
    """The minimal handler interface the JSON helpers use."""

    def __init__(self, body: bytes = b"", headers: dict[str, str] | None = None) -> None:
        self.wfile = io.BytesIO()
        self.rfile = io.BytesIO(body)
        self.headers = headers or {}
        self.status: int | None = None

    def send_response(self, status: int) -> None:
        self.status = status

    def send_header(self, name: str, value: str) -> None:
        self.headers[name] = value

    def end_headers(self) -> None:
        pass

    def payload(self) -> dict[str, object]:
        return json.loads(self.wfile.getvalue())


def make_registry(tmp_path: Path) -> ScenarioRegistry:
    directory = tmp_path / "echo"
    directory.mkdir()
    (directory / "backend.py").write_text(BACKEND_SOURCE, encoding="utf-8")
    return ScenarioRegistry(tmp_path)


def test_a_scenario_backend_is_discovered(tmp_path: Path) -> None:
    registry = make_registry(tmp_path)
    assert registry.ids() == ("echo",)
    assert registry.find("echo") is not None
    assert registry.find("missing") is None


def test_get_and_post_reach_the_scenario(tmp_path: Path) -> None:
    backend = make_registry(tmp_path).find("echo")
    assert backend is not None
    get_handler = FakeHandler()
    assert backend.handle_get(get_handler, "/items", {"q": ["needle"]}) is True
    assert get_handler.status == 200
    assert get_handler.payload() == {"path": "/items", "q": "needle"}

    body = json.dumps({"value": 7}).encode()
    post_handler = FakeHandler(body, {"Content-Length": str(len(body))})
    assert backend.handle_post(post_handler, "/save", JsonResponse.read(post_handler) or {}) is True
    assert post_handler.status == 201
    assert post_handler.payload() == {"path": "/save", "value": 7}


def test_an_unknown_scenario_answers_404(tmp_path: Path) -> None:
    registry = ScenarioRegistry(tmp_path / "missing")
    assert registry.ids() == ()


def test_one_broken_backend_does_not_stop_the_others(tmp_path: Path) -> None:
    good = tmp_path / "echo"
    good.mkdir()
    (good / "backend.py").write_text(BACKEND_SOURCE, encoding="utf-8")
    broken = tmp_path / "broken"
    broken.mkdir()
    (broken / "backend.py").write_text("raise RuntimeError('half written')\n", encoding="utf-8")
    registry = ScenarioRegistry(tmp_path)
    assert registry.ids() == ("echo",)
    assert "broken" in registry.errors


def test_the_route_splitter() -> None:
    from server import DemoHandler

    assert DemoHandler.scenario_route("/scenarios/api/echo/items/1") == ("echo", "/items/1")
    assert DemoHandler.scenario_route("/scenarios/api/echo") == ("echo", "/")
    assert DemoHandler.scenario_route("/chat/api/sessions") is None
    assert DemoHandler.scenario_route("/demo/index.html") is None
