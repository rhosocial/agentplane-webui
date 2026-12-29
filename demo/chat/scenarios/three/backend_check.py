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
    """The assertions: per-project scenes, commits, effects and routing."""

    def __init__(self) -> None:
        registry = ScenarioRegistry(HERE.parent)
        backend = registry.find("three")
        assert backend is not None, "the three backend was not discovered"
        self.backend: ScenarioBackend = backend
        self.checks = 0

    def run(self) -> None:
        self.check_scenes()
        self.check_commits()
        self.check_effects()
        self.check_routing()
        print(f"ok: {self.checks} checks passed")

    # ---- helpers ------------------------------------------------------------
    def get(self, path: str, query: dict[str, list[str]] | None = None) -> FakeHandler:
        handler = FakeHandler()
        assert self.backend.handle_get(handler, path, query or {}) is True
        return handler

    def post(self, path: str, payload: dict[str, Any]) -> FakeHandler:
        handler = FakeHandler()
        assert self.backend.handle_post(handler, path, payload) is True
        return handler

    def expect(self, actual: Any, expected: Any) -> None:
        assert actual == expected, f"expected {expected!r}, got {actual!r}"
        self.checks += 1

    # ---- checks -------------------------------------------------------------
    def check_scenes(self) -> None:
        default = self.get("/scene")
        self.expect(default.status, 200)
        body = default.payload()
        self.expect(body["project"], "living-room")
        self.expect(body["sceneVersion"], 12)
        node_ids = {node["id"] for node in body["scene"]["nodes"]}
        self.expect("sofa" in node_ids, True)
        self.expect(body["scene"]["room"]["width"], 3.65)

        kitchen = self.get("/scene", {"project": ["kitchen"]}).payload()
        self.expect(kitchen["project"], "kitchen")
        kitchen_ids = {node["id"] for node in kitchen["scene"]["nodes"]}
        self.expect("island" in kitchen_ids, True)
        self.expect("sofa" in kitchen_ids, False)

        self.expect(self.get("/scene", {"project": ["garage"]}).status, 404)
        self.expect(self.get("/scene", {"project": [""]}).status, 404)

        for project in ("living-room", "bedroom", "bathroom", "kitchen"):
            handler = self.get("/scene", {"project": [project]})
            self.expect(handler.status, 200)

    def check_commits(self) -> None:
        self.expect(
            self.post("/commit", {"project": "living-room", "version": 13}).payload(),
            {"project": "living-room", "stored": 13},
        )
        self.expect(
            self.post("/commit", {"project": "bedroom", "version": 20}).payload(),
            {"project": "bedroom", "stored": 20},
        )
        stale = self.post("/commit", {"project": "living-room", "version": 12})
        self.expect(stale.status, 409)
        self.expect(stale.payload()["stored"], 13)
        self.expect(self.post("/commit", {"project": "garage", "version": 2}).status, 404)
        self.expect(self.post("/commit", {"project": "kitchen", "version": "13"}).status, 400)
        self.expect(self.post("/commit", {"project": "kitchen", "version": 0}).status, 400)
        self.expect(self.post("/commit", {"project": "kitchen", "version": True}).status, 400)
        self.expect(self.post("/commit", {"version": 14}).status, 200)  # default project

    def check_effects(self) -> None:
        handler = self.post(
            "/effect", {"project": "living-room", "kind": "bloom", "targetId": "sofa"}
        )
        self.expect(handler.status, 200)
        self.expect(handler.payload()["effect"]["params"], {"strength": 0.6})
        self.expect(handler.payload()["project"], "living-room")

        wrong_room = self.post(
            "/effect", {"project": "kitchen", "kind": "bloom", "targetId": "sofa"}
        )
        self.expect(wrong_room.status, 400)
        self.expect(wrong_room.payload()["error"], "invalid_target")

        tuned = self.post(
            "/effect",
            {"project": "bedroom", "kind": "glow", "targetId": "bed", "params": {"strength": 1.1}},
        )
        self.expect(tuned.payload()["effect"]["params"], {"strength": 1.1})
        self.expect(self.post("/effect", {"project": "garage", "kind": "bloom"}).status, 404)
        self.expect(
            self.post(
                "/effect", {"project": "bedroom", "kind": "sparkle", "targetId": "bed"}
            ).status,
            400,
        )
        bad_param = self.post(
            "/effect",
            {"project": "bedroom", "kind": "bloom", "targetId": "bed", "params": {"strength": 9}},
        )
        self.expect(bad_param.status, 400)
        self.expect(bad_param.payload()["error"], "param_out_of_range")

    def check_routing(self) -> None:
        self.expect(self.get("/missing").status, 404)
        self.expect(self.post("/missing", {}).status, 404)
        self.expect(self.get("/scene/").status, 200)


if __name__ == "__main__":
    BackendCheck().run()
