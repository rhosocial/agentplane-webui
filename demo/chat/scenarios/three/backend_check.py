# demo/chat/scenarios/three/backend_check.py

"""Drive the three scenario backend without the demo server.

Run from the repository root:

    .\\.venv3.14\\Scripts\\python.exe demo/chat/scenarios/three/backend_check.py

The backend is discovered through the real ``ScenarioRegistry``, so this
exercises the same import path the server uses, then answers requests with a
fake handler that captures the JSON response.
"""

from __future__ import annotations

import io
import json
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
DEMO = HERE.parents[2]
if str(DEMO) not in sys.path:
    sys.path.insert(0, str(DEMO))

from scenario_backend import ScenarioBackend, ScenarioRegistry  # noqa: E402


class FakeHandler:
    """The minimal handler interface the JSON helpers use."""

    def __init__(self) -> None:
        self.wfile = io.BytesIO()
        self.rfile = io.BytesIO()
        self.headers: dict[str, str] = {}
        self.status: int | None = None

    def send_response(self, status: int) -> None:
        self.status = status

    def send_header(self, name: str, value: str) -> None:
        pass

    def end_headers(self) -> None:
        pass

    def payload(self) -> dict[str, Any]:
        return json.loads(self.wfile.getvalue())


class BackendCheck:
    """The assertions: scene, commit, effect and routing."""

    def __init__(self) -> None:
        registry = ScenarioRegistry(HERE.parent)
        backend = registry.find("three")
        assert backend is not None, "the three backend was not discovered"
        self.backend: ScenarioBackend = backend
        self.checks = 0

    def run(self) -> None:
        self.check_scene()
        self.check_commit()
        self.check_effect()
        self.check_routing()
        print(f"ok: {self.checks} checks passed")

    # ---- helpers ------------------------------------------------------------
    def get(self, path: str) -> FakeHandler:
        handler = FakeHandler()
        assert self.backend.handle_get(handler, path, {}) is True
        return handler

    def post(self, path: str, payload: dict[str, Any]) -> FakeHandler:
        handler = FakeHandler()
        assert self.backend.handle_post(handler, path, payload) is True
        return handler

    def expect(self, actual: Any, expected: Any) -> None:
        assert actual == expected, f"expected {expected!r}, got {actual!r}"
        self.checks += 1

    # ---- checks -------------------------------------------------------------
    def check_scene(self) -> None:
        handler = self.get("/scene")
        self.expect(handler.status, 200)
        body = handler.payload()
        self.expect(body["sceneVersion"], 12)
        node_ids = {node["id"] for node in body["scene"]["nodes"]}
        expected_ids = {"studio", "cube", "sphere", "particles", "key-light", "rim-light", "camera"}
        self.expect(node_ids, expected_ids)
        self.expect(len(body["scene"]["materials"]), 3)
        self.expect([effect["kind"] for effect in body["scene"]["effects"]], ["bloom", "outline"])

    def check_commit(self) -> None:
        self.expect(self.post("/commit", {"version": 13}).payload(), {"stored": 13})
        stale = self.post("/commit", {"version": 12})
        self.expect(stale.status, 409)
        self.expect(stale.payload(), {"error": "stale_version", "stored": 13})
        self.expect(self.post("/commit", {"version": "13"}).status, 400)
        self.expect(self.post("/commit", {"version": 0}).status, 400)
        self.expect(self.post("/commit", {"version": True}).status, 400)
        self.expect(self.post("/commit", {}).status, 400)
        self.expect(self.post("/commit", {"version": 20}).payload(), {"stored": 20})

    def check_effect(self) -> None:
        handler = self.post("/effect", {"kind": "bloom", "targetId": "cube"})
        self.expect(handler.status, 200)
        self.expect(
            handler.payload(),
            {"effect": {"kind": "bloom", "targetId": "cube", "params": {"strength": 0.6}}},
        )
        tuned = self.post(
            "/effect",
            {"kind": "glow", "targetId": "sphere", "params": {"strength": 1.1}},
        )
        self.expect(tuned.payload()["effect"]["params"], {"strength": 1.1})
        self.expect(self.post("/effect", {"kind": "sparkle", "targetId": "cube"}).status, 400)
        self.expect(self.post("/effect", {"kind": "bloom", "targetId": "ghost"}).status, 400)
        wrong_param = self.post(
            "/effect", {"kind": "bloom", "targetId": "cube", "params": {"width": 1}}
        )
        self.expect(wrong_param.status, 400)
        self.expect(
            self.post(
                "/effect", {"kind": "bloom", "targetId": "cube", "params": {"strength": 9}}
            ).status,
            400,
        )
        self.expect(
            self.post(
                "/effect", {"kind": "bloom", "targetId": "cube", "params": {"strength": "high"}}
            ).status,
            400,
        )

    def check_routing(self) -> None:
        self.expect(self.get("/missing").status, 404)
        self.expect(self.post("/missing", {}).status, 404)
        self.expect(self.get("/scene/").status, 200)


if __name__ == "__main__":
    BackendCheck().run()
