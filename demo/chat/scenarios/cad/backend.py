# demo/chat/scenarios/cad/backend.py

"""The CAD scenario's mock service: the apartment plan, its layers and a
small propose/apply pipeline.

``plan.json`` is the single source of the apartment -- the page draws the same
file -- so the service never keeps a second copy of the geometry. Proposals
live in memory and are applied atomically under a lock; a version mismatch is
answered with 409 so a client can reload before retrying.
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
    PLAN = Path(__file__).resolve().parent / "plan.json"
    MAX_SELECTION = 50
    DIMENSION_OFFSET = -400

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.document: dict[str, Any] = json.loads(self.PLAN.read_text(encoding="utf-8"))
        self.proposals: dict[str, dict[str, Any]] = {}
        self.sequence = 0

    # ---- lookups ------------------------------------------------------------
    def entity(self, entity_id: str) -> dict[str, Any] | None:
        return next(
            (entity for entity in self.document["entities"] if entity["id"] == entity_id),
            None,
        )

    def layer(self, layer_id: str) -> dict[str, Any] | None:
        return next(
            (layer for layer in self.document["layers"] if layer["id"] == layer_id),
            None,
        )

    def is_locked(self, entity: dict[str, Any]) -> bool:
        layer = self.layer(entity["layerId"])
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
        with self.lock:
            if path == "/drawing":
                payload = self.document
                JsonResponse.send(handler, 200, payload)
                return True
            if path == "/layers":
                payload = self.layers_payload()
                JsonResponse.send(handler, 200, payload)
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

    # ---- payloads -----------------------------------------------------------
    def layers_payload(self) -> dict[str, Any]:
        counts: dict[str, int] = {}
        for entity in self.document["entities"]:
            layer_id = entity["layerId"]
            counts[layer_id] = counts.get(layer_id, 0) + 1
        return {
            "drawingId": self.document["id"],
            "version": self.document["version"],
            "layers": [
                {**layer, "count": counts.get(layer["id"], 0)} for layer in self.document["layers"]
            ],
        }

    def version_conflict(self, handler: Any, base_version: Any) -> bool:
        """Validate an optional ``baseVersion``; True means already answered."""
        if base_version is None:
            return False
        if not isinstance(base_version, int) or isinstance(base_version, bool):
            JsonResponse.send(handler, 422, {"error": "invalid_base_version"})
            return True
        if base_version != self.document["version"]:
            JsonResponse.send(
                handler,
                409,
                {"error": "version_conflict", "version": self.document["version"]},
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

    # ---- propose ------------------------------------------------------------
    def propose(self, handler: Any, payload: dict[str, Any]) -> None:
        entity_ids = payload.get("entityIds")
        if not self.valid_selection(entity_ids):
            JsonResponse.send(handler, 422, {"error": "invalid_selection"})
            return
        with self.lock:
            if self.version_conflict(handler, payload.get("baseVersion")):
                return
            entities = [self.entity(entity_id) for entity_id in entity_ids]
            unknown = [
                entity_id
                for entity_id, entity in zip(entity_ids, entities, strict=True)
                if entity is None
            ]
            if unknown:
                JsonResponse.send(handler, 422, {"error": "unknown_entity", "ids": unknown})
                return
            locked = [
                entity["id"] for entity in entities if entity is not None and self.is_locked(entity)
            ]
            if locked:
                JsonResponse.send(handler, 422, {"error": "locked_layer", "ids": locked})
                return
            if not any(self.entity_points(entity) for entity in entities if entity is not None):
                JsonResponse.send(handler, 422, {"error": "unsupported_entity"})
                return
            self.sequence += 1
            proposal = self.build_proposal(
                f"p-{self.sequence}", [entity for entity in entities if entity is not None]
            )
            self.proposals[proposal["proposalId"]] = proposal
            JsonResponse.send(handler, 200, proposal)

    def build_proposal(self, proposal_id: str, entities: list[dict[str, Any]]) -> dict[str, Any]:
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
            "baseVersion": self.document["version"],
            "state": "pending",
            "reasonKey": "cad.chat.proposal.reason.backend",
            "operations": [operation],
            "diff": [
                {"op": "add", "id": dimension_id, "kind": "dimension"},
            ],
        }

    # ---- apply --------------------------------------------------------------
    def apply(self, handler: Any, payload: dict[str, Any]) -> None:
        proposal_id = payload.get("proposalId")
        if not isinstance(proposal_id, str) or not proposal_id:
            JsonResponse.send(handler, 422, {"error": "invalid_proposal"})
            return
        with self.lock:
            if self.version_conflict(handler, payload.get("baseVersion")):
                return
            proposal = self.proposals.get(proposal_id)
            if proposal is None:
                JsonResponse.send(handler, 404, {"error": "unknown_proposal"})
                return
            if proposal["state"] != "pending":
                JsonResponse.send(
                    handler,
                    409,
                    {"error": "already_applied", "version": self.document["version"]},
                )
                return
            if proposal["baseVersion"] != self.document["version"]:
                JsonResponse.send(
                    handler,
                    409,
                    {"error": "version_conflict", "version": self.document["version"]},
                )
                return
            for operation in proposal["operations"]:
                self.apply_operation(operation)
            self.document["version"] += 1
            proposal["state"] = "applied"
            JsonResponse.send(
                handler,
                200,
                {
                    "proposalId": proposal_id,
                    "version": self.document["version"],
                    "applied": len(proposal["operations"]),
                    "entities": len(self.document["entities"]),
                },
            )

    def apply_operation(self, operation: dict[str, Any]) -> None:
        kind = operation.get("op")
        if kind == "add":
            self.document["entities"].append(operation["entity"])
        elif kind == "update":
            target = self.entity(operation["id"])
            if target is not None:
                target.update(operation["patch"])
        elif kind == "remove":
            self.document["entities"] = [
                entity for entity in self.document["entities"] if entity["id"] != operation["id"]
            ]
