# demo/scenario_backend.py

"""Per-scenario mock services.

A Copilot scenario may ship ``demo/chat/scenarios/<id>/backend.py`` with one
``ScenarioBackend`` subclass. The registry imports it at startup and the demo
handler routes ``/scenarios/api/<id>/<path>`` to it, so scenarios never share
a mutable module and the request/response code is written once.
"""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

MAX_BODY = 1_000_000


class JsonResponse:
    """The shared JSON request and response helpers."""

    @staticmethod
    def send(handler: Any, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        handler.send_response(status)
        handler.send_header("Content-Type", "application/json; charset=utf-8")
        handler.send_header("Content-Length", str(len(body)))
        handler.send_header("Cache-Control", "no-store")
        handler.end_headers()
        handler.wfile.write(body)

    @staticmethod
    def read(handler: Any) -> dict[str, Any] | None:
        length = int(handler.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > MAX_BODY:
            return None
        try:
            payload = json.loads(handler.rfile.read(length) or b"{}")
        except (ValueError, UnicodeDecodeError):
            return None
        return payload if isinstance(payload, dict) else None

    @staticmethod
    def query(handler: Any) -> dict[str, list[str]]:
        return parse_qs(urlparse(handler.path).query)


class ScenarioBackend:
    """One scenario's mock service; a subclass routes its own paths.

    ``path`` is the part after ``/scenarios/api/<id>`` and always starts with
    a slash. Return ``True`` when the request was answered.
    """

    scenario: str = ""

    def handle_get(self, handler: Any, path: str, query: dict[str, list[str]]) -> bool:
        JsonResponse.send(handler, 404, {"error": "not_found"})
        return True

    def handle_post(self, handler: Any, path: str, payload: dict[str, Any]) -> bool:
        JsonResponse.send(handler, 404, {"error": "not_found"})
        return True


class ScenarioRegistry:
    """The scenario backends discovered from their directories."""

    FILENAME = "backend.py"

    def __init__(self, directory: Path) -> None:
        self.directory = directory
        self.errors: dict[str, str] = {}
        self._backends: dict[str, ScenarioBackend] = {}
        if directory.is_dir():
            for path in sorted(directory.glob(f"*/{self.FILENAME}")):
                self.register(path)
            for scenario, error in self.errors.items():
                print(f"scenario backend {scenario} failed to load: {error}")

    def register(self, path: Path) -> None:
        """Import one backend module and keep the subclass it defines.

        One broken (or half-written) scenario must not stop the demo server:
        the failure is recorded and the other scenarios still load.
        """
        module_name = f"scenario_{path.parent.name}"
        spec = importlib.util.spec_from_file_location(module_name, path)
        if spec is None or spec.loader is None:
            return
        module = importlib.util.module_from_spec(spec)
        try:
            spec.loader.exec_module(module)
        except Exception as error:  # noqa: BLE001 - isolate one scenario
            self.errors[path.parent.name] = str(error)
            return
        for value in vars(module).values():
            if (
                isinstance(value, type)
                and issubclass(value, ScenarioBackend)
                and value is not ScenarioBackend
            ):
                backend = value()
                self._backends[backend.scenario] = backend

    def find(self, scenario: str) -> ScenarioBackend | None:
        return self._backends.get(scenario)

    def ids(self) -> tuple[str, ...]:
        return tuple(sorted(self._backends))
