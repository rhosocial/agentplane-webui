# demo/chat/scenarios/three/backend.py

"""Mock service for the 3D effect-editing Copilot scenario.

``ScenarioRegistry`` imports this module at startup and routes
``/scenarios/api/three/...`` to the single ``ThreeBackend`` subclass:

    GET  /scenarios/api/three/scene    the initial scene document
    POST /scenarios/api/three/commit  store a committed scene version
    POST /scenarios/api/three/effect  validate an effect and return its preset

The document mirrors the demo's SceneStore, so the page can hydrate from the
service when it runs and keep its local copy when it does not. The committed
version is the only state shared between requests, and it is guarded by a lock.
"""

from __future__ import annotations

import math
import threading
from typing import Any

from scenario_backend import JsonResponse, ScenarioBackend


class ThreeBackend(ScenarioBackend):
    """The 3D scenario's mock scene, version chain and effect presets."""

    scenario = "three"

    INITIAL_VERSION = 12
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
        self._version = self.INITIAL_VERSION
        self._commits: list[int] = []
        self._scene = self._initial_scene()

    # ---- requests -----------------------------------------------------------
    def handle_get(self, handler: Any, path: str, query: dict[str, list[str]]) -> bool:
        if self._route(path) == "/scene":
            with self._lock:
                payload = {"sceneVersion": self._version, "scene": self._scene}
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
        version = payload.get("version")
        if (
            isinstance(version, bool)
            or not isinstance(version, int)
            or not 1 <= version <= self.MAX_VERSION
        ):
            JsonResponse.send(handler, 400, {"error": "invalid_version"})
            return True
        with self._lock:
            stale = version < self._version
            if not stale:
                self._version = version
                self._commits.append(version)
            stored = self._version
        if stale:
            JsonResponse.send(handler, 409, {"error": "stale_version", "stored": stored})
        else:
            JsonResponse.send(handler, 200, {"stored": stored})
        return True

    # ---- effect presets -----------------------------------------------------
    def _effect(self, handler: Any, payload: dict[str, Any]) -> bool:
        kind = payload.get("kind")
        if not isinstance(kind, str) or kind not in self.EFFECT_DEFAULTS:
            JsonResponse.send(handler, 400, {"error": "invalid_kind"})
            return True
        target = payload.get("targetId")
        if (
            not isinstance(target, str)
            or not target
            or len(target) > self.MAX_ID_LENGTH
            or target not in self._node_ids()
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
        JsonResponse.send(handler, 200, {"effect": preset})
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

    def _node_ids(self) -> set[str]:
        return {str(node["id"]) for node in self._scene["nodes"]}

    # ---- the demo document --------------------------------------------------
    @staticmethod
    def _identity(position: list[float], rotation: list[float] | None = None) -> dict:
        return {
            "position": position,
            "rotation": rotation or [0.0, 0.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
        }

    @classmethod
    def _node(
        cls,
        node_id: str,
        kind: str,
        name_key: str,
        parent_id: str | None,
        position: list[float],
        *,
        rotation: list[float] | None = None,
        **extra: Any,
    ) -> dict[str, Any]:
        return {
            "id": node_id,
            "kind": kind,
            "nameKey": name_key,
            "parentId": parent_id,
            "visible": True,
            "locked": False,
            "transform": cls._identity(position, rotation),
            **extra,
        }

    @staticmethod
    def _material(
        material_id: str, name_key: str, color: str, roughness: float, metalness: float
    ) -> dict[str, Any]:
        return {
            "id": material_id,
            "nameKey": name_key,
            "color": color,
            "roughness": roughness,
            "metalness": metalness,
        }

    @classmethod
    def _initial_scene(cls) -> dict[str, Any]:
        return {
            "id": "studio-scene",
            "name": "Studio",
            "nodes": [
                cls._node(
                    "studio",
                    "group",
                    "threejs.node.studio",
                    None,
                    [0.0, 0.0, 0.0],
                    children=["cube", "sphere", "particles"],
                ),
                cls._node(
                    "cube",
                    "mesh",
                    "threejs.node.cube",
                    "studio",
                    [-1.1, 0.6, 0.0],
                    rotation=[0.0, 18.0, 0.0],
                    geometry="box",
                    materialId="mat-frost",
                ),
                cls._node(
                    "sphere",
                    "mesh",
                    "threejs.node.sphere",
                    "studio",
                    [1.05, 0.55, -0.35],
                    geometry="sphere",
                    materialId="mat-coral",
                ),
                cls._node(
                    "particles",
                    "particles",
                    "threejs.node.particles",
                    "studio",
                    [0.1, 0.15, 1.15],
                    count=26,
                    materialId="mat-glow",
                ),
                cls._node(
                    "key-light",
                    "light",
                    "threejs.node.keyLight",
                    None,
                    [-2.4, 3.2, 2.1],
                    rotation=[-40.0, -20.0, 0.0],
                    light={"type": "directional", "color": "#ffe9c4", "intensity": 1.2},
                ),
                cls._node(
                    "rim-light",
                    "light",
                    "threejs.node.rimLight",
                    None,
                    [2.6, 1.8, -2.2],
                    light={"type": "point", "color": "#9db8ff", "intensity": 0.7},
                ),
                cls._node(
                    "camera",
                    "camera",
                    "threejs.node.camera",
                    None,
                    [4.2, 2.3, 4.2],
                    rotation=[18.0, 45.0, 0.0],
                    camera={"fov": 45},
                ),
            ],
            "materials": [
                cls._material("mat-frost", "threejs.material.frost", "#7aa2ff", 0.35, 0.1),
                cls._material("mat-coral", "threejs.material.coral", "#ff8a80", 0.55, 0.05),
                cls._material("mat-glow", "threejs.material.emissive", "#ffd166", 0.3, 0.0),
            ],
            "effects": [
                {"id": "fx-bloom", "kind": "bloom", "enabled": True, "params": {"strength": 0.6}},
                {
                    "id": "fx-outline",
                    "kind": "outline",
                    "enabled": False,
                    "params": {"width": 1.5},
                },
            ],
        }
