# demo/chat/scenarios/cad/backend.py

"""The CAD scenario's mock service: every demo project, its layers and a
small propose/apply pipeline.

``plans/<id>.json`` is the single source of the drawings -- the page loads the
same files -- so the service never keeps a second copy of the geometry.
Proposals live in memory per project and floor and are applied atomically
under a lock; a version mismatch is answered with 409 so a client can reload
before retrying.
"""

from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any

from scenario_backend import JsonResponse, ScenarioBackend


class CadBackend(ScenarioBackend):
    """Routes ``/scenarios/api/cad/*``: drawing, layers, propose, apply."""

    scenario = "cad"
    PLANS = Path(__file__).resolve().parent / "plans"
    DEFAULT_PROJECT = "three-bedroom"
    MAX_SELECTION = 50
    DIMENSION_OFFSET = -400

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.projects: dict[str, dict[str, Any]] = {}
        for path in sorted(self.PLANS.glob("*.json")):
            if path.name.endswith(".plan.json"):
                # The structured plan sources are not the served payloads.
                continue
            project = json.loads(path.read_text(encoding="utf-8"))
            self.projects[str(project["id"])] = project
        self.states: dict[tuple[str, str], dict[str, Any]] = {}
        for project in self.projects.values():
            for floor in project["floors"]:
                self.states[(project["id"], floor["id"])] = {
                    "document": json.loads(json.dumps(floor["document"])),
                    "proposals": {},
                    "sequence": 0,
                }

    # ---- lookups ------------------------------------------------------------
    @staticmethod
    def first(values: list[str] | None) -> str | None:
        return values[0] if values else None

    def project_of(self, project_id: str | None) -> dict[str, Any] | None:
        return self.projects.get(project_id or self.DEFAULT_PROJECT)

    def floor_of(self, project: dict[str, Any], floor_id: str | None) -> dict[str, Any] | None:
        if floor_id is None:
            return project["floors"][0]
        return next((floor for floor in project["floors"] if floor["id"] == floor_id), None)

    def state(self, project: dict[str, Any], floor_id: str) -> dict[str, Any]:
        return self.states[(project["id"], floor_id)]

    def entity(self, document: dict[str, Any], entity_id: str) -> dict[str, Any] | None:
        return next(
            (entity for entity in document["entities"] if entity["id"] == entity_id),
            None,
        )

    def layer(self, document: dict[str, Any], layer_id: str) -> dict[str, Any] | None:
        return next(
            (layer for layer in document["layers"] if layer["id"] == layer_id),
            None,
        )

    def is_locked(self, document: dict[str, Any], entity: dict[str, Any]) -> bool:
        layer = self.layer(document, entity["layerId"])
        return bool(layer and layer["locked"])

    def entity_points(self, entity: dict[str, Any]) -> list[dict[str, float]]:
        """The points a dimension can be derived from, one list per kind."""
        kind = entity.get("kind")
        if kind == "line":
            return [entity["a"], entity["b"]]
        if kind == "polyline":
            return list(entity["points"])
        if kind == "text":
            return [entity["position"]]
        if kind in ("arc", "circle"):
            center = entity["center"]
            radius = entity["radius"]
            return [
                {"x": center["x"] - radius, "y": center["y"] - radius},
                {"x": center["x"] + radius, "y": center["y"] + radius},
            ]
        if kind == "dimension":
            return [entity["a"], entity["b"]] if "a" in entity and "b" in entity else []
        return []

    # ---- HTTP ---------------------------------------------------------------
    def handle_get(self, handler: Any, path: str, query: dict[str, list[str]]) -> bool:
        if path == "/drawing":
            self.get_drawing(handler, query)
            return True
        if path == "/layers":
            self.get_layers(handler, query)
            return True
        JsonResponse.send(handler, 404, {"error": "not_found"})
        return True

    def handle_post(self, handler: Any, path: str, payload: dict[str, Any]) -> bool:
        if path == "/propose":
            self.propose(handler, payload)
            return True
        if path == "/apply":
            self.apply(handler, payload)
            return True
        JsonResponse.send(handler, 404, {"error": "not_found"})
        return True

    # ---- GET ----------------------------------------------------------------
    def get_drawing(self, handler: Any, query: dict[str, list[str]]) -> None:
        project = self.project_of(self.first(query.get("project")))
        if project is None:
            JsonResponse.send(handler, 404, {"error": "unknown_project"})
            return
        floor_id = self.first(query.get("floor"))
        if floor_id is None:
            # Without a floor the whole project payload is returned.
            JsonResponse.send(handler, 200, project)
            return
        floor = self.floor_of(project, floor_id)
        if floor is None:
            JsonResponse.send(handler, 404, {"error": "unknown_floor"})
            return
        with self.lock:
            JsonResponse.send(handler, 200, self.state(project, floor_id)["document"])

    def get_layers(self, handler: Any, query: dict[str, list[str]]) -> None:
        project = self.project_of(self.first(query.get("project")))
        if project is None:
            JsonResponse.send(handler, 404, {"error": "unknown_project"})
            return
        floor = self.floor_of(project, self.first(query.get("floor")))
        if floor is None:
            JsonResponse.send(handler, 404, {"error": "unknown_floor"})
            return
        with self.lock:
            document = self.state(project, floor["id"])["document"]
            JsonResponse.send(handler, 200, self.layers_payload(project, floor, document))

    def layers_payload(
        self, project: dict[str, Any], floor: dict[str, Any], document: dict[str, Any]
    ) -> dict[str, Any]:
        counts: dict[str, int] = {}
        for entity in document["entities"]:
            layer_id = entity["layerId"]
            counts[layer_id] = counts.get(layer_id, 0) + 1
        return {
            "drawingId": document["id"],
            "project": project["id"],
            "floor": floor["id"],
            "version": document["version"],
            "layers": [
                {**layer, "count": counts.get(layer["id"], 0)} for layer in document["layers"]
            ],
        }

    # ---- POST ---------------------------------------------------------------
    def target(self, handler: Any, payload: dict[str, Any]) -> tuple[dict[str, Any], str] | None:
        """Validate the project and floor a write payload names."""
        project = self.project_of(payload.get("project"))
        if project is None:
            JsonResponse.send(handler, 404, {"error": "unknown_project"})
            return None
        floor = self.floor_of(project, payload.get("floor"))
        if floor is None:
            JsonResponse.send(handler, 404, {"error": "unknown_floor"})
            return None
        return project, floor["id"]

    def version_conflict(self, handler: Any, base_version: Any, document: dict[str, Any]) -> bool:
        """Validate an optional ``baseVersion``; True means already answered."""
        if base_version is None:
            return False
        if not isinstance(base_version, int) or isinstance(base_version, bool):
            JsonResponse.send(handler, 422, {"error": "invalid_base_version"})
            return True
        if base_version != document["version"]:
            JsonResponse.send(
                handler,
                409,
                {"error": "version_conflict", "version": document["version"]},
            )
            return True
        return False

    def valid_selection(self, entity_ids: Any) -> bool:
        if not isinstance(entity_ids, list) or not entity_ids:
            return False
        if len(entity_ids) > self.MAX_SELECTION:
            return False
        if len(set(entity_ids)) != len(entity_ids):
            return False
        return all(isinstance(item, str) and item for item in entity_ids)

    def propose(self, handler: Any, payload: dict[str, Any]) -> None:
        target = self.target(handler, payload)
        if target is None:
            return
        project, floor_id = target
        entity_ids = payload.get("entityIds")
        if not self.valid_selection(entity_ids):
            JsonResponse.send(handler, 422, {"error": "invalid_selection"})
            return
        with self.lock:
            state = self.state(project, floor_id)
            document = state["document"]
            if self.version_conflict(handler, payload.get("baseVersion"), document):
                return
            entities = [self.entity(document, entity_id) for entity_id in entity_ids]
            unknown = [
                entity_id
                for entity_id, entity in zip(entity_ids, entities, strict=True)
                if entity is None
            ]
            if unknown:
                JsonResponse.send(handler, 422, {"error": "unknown_entity", "ids": unknown})
                return
            locked = [
                entity["id"]
                for entity in entities
                if entity is not None and self.is_locked(document, entity)
            ]
            if locked:
                JsonResponse.send(handler, 422, {"error": "locked_layer", "ids": locked})
                return
            if not any(self.entity_points(entity) for entity in entities if entity is not None):
                JsonResponse.send(handler, 422, {"error": "unsupported_entity"})
                return
            state["sequence"] += 1
            proposal = self.build_proposal(
                document,
                project,
                floor_id,
                f"p-{state['sequence']}",
                [entity for entity in entities if entity is not None],
            )
            state["proposals"][proposal["proposalId"]] = proposal
            JsonResponse.send(handler, 200, proposal)

    def build_proposal(
        self,
        document: dict[str, Any],
        project: dict[str, Any],
        floor_id: str,
        proposal_id: str,
        entities: list[dict[str, Any]],
    ) -> dict[str, Any]:
        """Dimension the selection: one new linear dimension around its bounds."""
        xs: list[float] = []
        ys: list[float] = []
        for entity in entities:
            for point in self.entity_points(entity):
                xs.append(point["x"])
                ys.append(point["y"])
        dimension_id = f"dim-auto-{proposal_id}"
        operation = {
            "op": "add",
            "entity": {
                "kind": "dimension",
                "id": dimension_id,
                "layerId": "dimensions",
                "dimKind": "linear",
                "refs": [],
                "a": {"x": min(xs), "y": min(ys)},
                "b": {"x": max(xs), "y": min(ys)},
                "offset": self.DIMENSION_OFFSET,
            },
        }
        return {
            "proposalId": proposal_id,
            "project": project["id"],
            "floor": floor_id,
            "baseVersion": document["version"],
            "state": "pending",
            "reasonKey": "cad.chat.proposal.reason.backend",
            "operations": [operation],
            "diff": [{"op": "add", "id": dimension_id, "kind": "dimension"}],
        }

    def apply(self, handler: Any, payload: dict[str, Any]) -> None:
        target = self.target(handler, payload)
        if target is None:
            return
        project, floor_id = target
        proposal_id = payload.get("proposalId")
        if not isinstance(proposal_id, str) or not proposal_id:
            JsonResponse.send(handler, 422, {"error": "invalid_proposal"})
            return
        with self.lock:
            state = self.state(project, floor_id)
            document = state["document"]
            if self.version_conflict(handler, payload.get("baseVersion"), document):
                return
            proposal = state["proposals"].get(proposal_id)
            if proposal is None:
                JsonResponse.send(handler, 404, {"error": "unknown_proposal"})
                return
            if proposal["state"] != "pending":
                JsonResponse.send(
                    handler,
                    409,
                    {"error": "already_applied", "version": document["version"]},
                )
                return
            if proposal["baseVersion"] != document["version"]:
                JsonResponse.send(
                    handler,
                    409,
                    {"error": "version_conflict", "version": document["version"]},
                )
                return
            for operation in proposal["operations"]:
                self.apply_operation(document, operation)
            document["version"] += 1
            proposal["state"] = "applied"
            JsonResponse.send(
                handler,
                200,
                {
                    "proposalId": proposal_id,
                    "project": project["id"],
                    "floor": floor_id,
                    "version": document["version"],
                    "applied": len(proposal["operations"]),
                    "entities": len(document["entities"]),
                },
            )

    def apply_operation(self, document: dict[str, Any], operation: dict[str, Any]) -> None:
        kind = operation.get("op")
        if kind == "add":
            document["entities"].append(operation["entity"])
        elif kind == "update":
            target = self.entity(document, operation["id"])
            if target is not None:
                target.update(operation["patch"])
        elif kind == "remove":
            document["entities"] = [
                entity for entity in document["entities"] if entity["id"] != operation["id"]
            ]
