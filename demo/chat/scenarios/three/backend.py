# demo/chat/scenarios/three/backend.py

"""Mock service for the 3D effect-editing Copilot scenario.

``ScenarioRegistry`` imports this module at startup and routes
``/scenarios/api/three/...`` to the single ``ThreeBackend`` subclass:

    GET  /scenarios/api/three/scene?project=<id>  a project's scene document
    POST /scenarios/api/three/commit              store a committed version
    POST /scenarios/api/three/effect              validate an effect preset

The scene documents are the same JSON files the page loads from ``scenes/``,
so the service and the static fallback never disagree. Each project keeps its
own version chain; the only state shared between requests is guarded by a lock.
Unknown project ids answer 404.
"""

from __future__ import annotations

import json
import math
import threading
from pathlib import Path
from typing import Any

from scenario_backend import JsonResponse, ScenarioBackend


class ProjectState:
    """One room's document and its committed version chain."""

    def __init__(self, document: dict[str, Any]) -> None:
        self.document = document
        version = document.get("version", 12)
        self.version = version if isinstance(version, int) and version > 0 else 12
        self.commits: list[int] = []

    def node_ids(self) -> set[str]:
        return {str(node["id"]) for node in self.document.get("nodes", [])}


class ThreeBackend(ScenarioBackend):
    """The 3D scenario's mock scenes, version chains and effect presets."""

    scenario = "three"

    SCENES = Path(__file__).resolve().parent / "scenes"
    DEFAULT_PROJECT = "living-room"
    MAX_VERSION = 1_000_000
    MAX_ID_LENGTH = 64
    EFFECT_DEFAULTS: dict[str, dict[str, float]] = {
        "bloom": {"strength": 0.6},
        "outline": {"width": 1.5},
        "noise": {"strength": 0.3},
        "glow": {"strength": 0.85},
        "drift": {"amplitude": 0.4},
    }
    PARAM_RANGES: dict[str, tuple[float, float]] = {
        "strength": (0.0, 2.0),
        "width": (0.5, 4.0),
        "amplitude": (0.0, 2.0),
    }

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._projects = self._read_scenes()

    # ---- scenes -------------------------------------------------------------
    def _read_scenes(self) -> dict[str, ProjectState]:
        projects: dict[str, ProjectState] = {}
        for path in sorted(self.SCENES.glob("*.json")):
            try:
                document = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            project_id = document.get("id") if isinstance(document, dict) else None
            if isinstance(project_id, str) and project_id:
                projects[project_id] = ProjectState(document)
        return projects

    def _default_project(self) -> str | None:
        if self.DEFAULT_PROJECT in self._projects:
            return self.DEFAULT_PROJECT
        return next(iter(sorted(self._projects)), None)

    def _project_id(self, value: Any) -> str | None:
        if value is None:
            return self._default_project()
        if isinstance(value, str) and value in self._projects:
            return value
        return None

    # ---- requests -----------------------------------------------------------
    def handle_get(self, handler: Any, path: str, query: dict[str, list[str]]) -> bool:
        if self._route(path) == "/scene":
            requested = query.get("project", [None])[0] if query else None
            project_id = self._project_id(requested)
            if project_id is None:
                JsonResponse.send(handler, 404, {"error": "unknown_project"})
                return True
            state = self._projects[project_id]
            with self._lock:
                version = state.version
            payload = {"project": project_id, "sceneVersion": version, "scene": state.document}
            JsonResponse.send(handler, 200, payload)
            return True
        return super().handle_get(handler, path, query)

    def handle_post(self, handler: Any, path: str, payload: dict[str, Any]) -> bool:
        route = self._route(path)
        if route == "/commit":
            return self._commit(handler, payload)
        if route == "/effect":
            return self._effect(handler, payload)
        return super().handle_post(handler, path, payload)

    @staticmethod
    def _route(path: str) -> str:
        return path.rstrip("/") or "/"

    # ---- commit -------------------------------------------------------------
    def _commit(self, handler: Any, payload: dict[str, Any]) -> bool:
        project_id = self._project_id(payload.get("project"))
        if project_id is None:
            JsonResponse.send(handler, 404, {"error": "unknown_project"})
            return True
        version = payload.get("version")
        if (
            isinstance(version, bool)
            or not isinstance(version, int)
            or not 1 <= version <= self.MAX_VERSION
        ):
            JsonResponse.send(handler, 400, {"error": "invalid_version"})
            return True
        state = self._projects[project_id]
        with self._lock:
            stale = version < state.version
            if not stale:
                state.version = version
                state.commits.append(version)
            stored = state.version
        if stale:
            JsonResponse.send(
                handler, 409, {"error": "stale_version", "project": project_id, "stored": stored}
            )
        else:
            JsonResponse.send(handler, 200, {"project": project_id, "stored": stored})
        return True

    # ---- effect presets -----------------------------------------------------
    def _effect(self, handler: Any, payload: dict[str, Any]) -> bool:
        project_id = self._project_id(payload.get("project"))
        if project_id is None:
            JsonResponse.send(handler, 404, {"error": "unknown_project"})
            return True
        kind = payload.get("kind")
        if not isinstance(kind, str) or kind not in self.EFFECT_DEFAULTS:
            JsonResponse.send(handler, 400, {"error": "invalid_kind"})
            return True
        target = payload.get("targetId")
        node_ids = self._projects[project_id].node_ids()
        if (
            not isinstance(target, str)
            or not target
            or len(target) > self.MAX_ID_LENGTH
            or target not in node_ids
        ):
            JsonResponse.send(handler, 400, {"error": "invalid_target"})
            return True
        params = payload.get("params", {})
        if not isinstance(params, dict):
            JsonResponse.send(handler, 400, {"error": "invalid_params"})
            return True
        merged = dict(self.EFFECT_DEFAULTS[kind])
        for key, value in params.items():
            error = self._param_error(kind, key, value)
            if error is not None:
                JsonResponse.send(handler, 400, {"error": error, "param": key})
                return True
            merged[key] = float(value)
        preset = {"kind": kind, "targetId": target, "params": merged}
        JsonResponse.send(handler, 200, {"project": project_id, "effect": preset})
        return True

    def _param_error(self, kind: str, key: Any, value: Any) -> str | None:
        if not isinstance(key, str) or key not in self.EFFECT_DEFAULTS[kind]:
            return "unknown_param"
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return "invalid_param"
        if not math.isfinite(value):
            return "invalid_param"
        low, high = self.PARAM_RANGES[key]
        if not low <= float(value) <= high:
            return "param_out_of_range"
        return None
