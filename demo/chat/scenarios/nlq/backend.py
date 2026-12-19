# demo/chat/scenarios/nlq/backend.py

"""Mock service for the NLQ Copilot scenario.

``ScenarioRegistry`` imports this module at startup and routes
``/scenarios/api/nlq/...`` to the single ``NlqBackend`` subclass:

    GET /scenarios/api/nlq/projects                  the preset projects
    GET /scenarios/api/nlq/saved-queries?project=id  the project's saved queries
    GET /scenarios/api/nlq/executions?project=id     the project's executions
    GET /scenarios/api/nlq/result?project=id         the project's result fixture

``project`` defaults to ``analytics-prod``; an unknown id answers 404. The
data mirrors the page's PROJECTS table, so the work surface can hydrate from
the service when it runs and keep its local copy when it does not.
"""

from __future__ import annotations

from typing import Any

from scenario_backend import JsonResponse, ScenarioBackend


class NlqBackend(ScenarioBackend):
    """The NLQ scenario's projects, executions and result fixtures."""

    scenario = "nlq"
    DEFAULT_PROJECT = "analytics-prod"

    PROJECTS: dict[str, dict[str, Any]] = {
        "analytics-prod": {
            "connection": "analytics-prod",
            "savedQueries": ["quarterly-failures", "provider-health"],
            "executions": [
                {
                    "id": "1042",
                    "status": "succeeded",
                    "rows": 3,
                    "latencyMs": 412,
                    "query": "quarterly-failures",
                    "readOnly": True,
                },
                {
                    "id": "1041",
                    "status": "rate_limited",
                    "rows": 0,
                    "latencyMs": 88,
                    "query": "provider-health",
                    "readOnly": True,
                },
                {
                    "id": "1040",
                    "status": "failed",
                    "rows": 0,
                    "latencyMs": 1200,
                    "query": "quarterly-failures",
                    "readOnly": True,
                },
            ],
            "result": {
                "captionKey": "nlq.project.analytics.caption",
                "columnKeys": [
                    "nlq.column.subject",
                    "nlq.column.status",
                    "nlq.column.count",
                ],
                "rows": [
                    ["service-billing", "failed", 18],
                    ["user-2", "failed", 6],
                    ["user-1", "rate_limited", 4],
                ],
            },
        },
        "billing-prod": {
            "connection": "billing-prod",
            "savedQueries": ["monthly-revenue", "refund-backlog"],
            "executions": [
                {
                    "id": "2031",
                    "status": "succeeded",
                    "rows": 12,
                    "latencyMs": 640,
                    "query": "monthly-revenue",
                    "readOnly": True,
                },
                {
                    "id": "2030",
                    "status": "failed",
                    "rows": 0,
                    "latencyMs": 980,
                    "query": "refund-backlog",
                    "readOnly": True,
                },
                {
                    "id": "2029",
                    "status": "succeeded",
                    "rows": 5,
                    "latencyMs": 305,
                    "query": "monthly-revenue",
                    "readOnly": True,
                },
            ],
            "result": {
                "captionKey": "nlq.project.billing.caption",
                "columnKeys": [
                    "nlq.column.month",
                    "nlq.column.gross",
                    "nlq.column.refunds",
                ],
                "rows": [
                    ["2026-10", 128400, 2300],
                    ["2026-11", 141900, 1870],
                    ["2026-12", 153200, 960],
                ],
            },
        },
        "support-prod": {
            "connection": "support-prod",
            "savedQueries": ["ticket-volume", "sla-breaches", "csat-summary"],
            "executions": [
                {
                    "id": "3050",
                    "status": "succeeded",
                    "rows": 8,
                    "latencyMs": 290,
                    "query": "ticket-volume",
                    "readOnly": True,
                },
                {
                    "id": "3049",
                    "status": "rate_limited",
                    "rows": 0,
                    "latencyMs": 75,
                    "query": "csat-summary",
                    "readOnly": True,
                },
                {
                    "id": "3048",
                    "status": "succeeded",
                    "rows": 4,
                    "latencyMs": 340,
                    "query": "sla-breaches",
                    "readOnly": True,
                },
            ],
            "result": {
                "captionKey": "nlq.project.support.caption",
                "columnKeys": [
                    "nlq.column.queue",
                    "nlq.column.open",
                    "nlq.column.breached",
                ],
                "rows": [
                    ["tier-1", 42, 3],
                    ["tier-2", 18, 1],
                    ["billing", 7, 0],
                ],
            },
        },
    }

    RESPONSE_KEYS = {
        "/saved-queries": "savedQueries",
        "/executions": "executions",
        "/result": "result",
    }

    # ---- requests -----------------------------------------------------------
    def handle_get(
        self, handler: Any, path: str, query: dict[str, list[str]]
    ) -> bool:
        route = path.rstrip("/") or "/"
        if route == "/projects":
            JsonResponse.send(handler, 200, self.projects())
            return True
        if route in self.RESPONSE_KEYS:
            project_id = self.project_id(query)
            project = self.PROJECTS.get(project_id)
            if project is None:
                JsonResponse.send(handler, 404, {"error": "unknown_project"})
                return True
            key = self.RESPONSE_KEYS[route]
            JsonResponse.send(handler, 200, {"project": project_id, key: project[key]})
            return True
        return super().handle_get(handler, path, query)

    # ---- helpers ------------------------------------------------------------
    @classmethod
    def project_id(cls, query: dict[str, list[str]]) -> str:
        values = query.get("project") or [cls.DEFAULT_PROJECT]
        return values[0]

    def projects(self) -> dict[str, Any]:
        return {
            "default": self.DEFAULT_PROJECT,
            "projects": [
                {
                    "id": project_id,
                    "connection": project["connection"],
                    "savedQueries": project["savedQueries"],
                    "executions": len(project["executions"]),
                }
                for project_id, project in self.PROJECTS.items()
            ],
        }
