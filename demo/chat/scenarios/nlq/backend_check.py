# demo/chat/scenarios/nlq/backend_check.py

"""Drive the NLQ scenario backend without the demo server.

Run from the repository root:

    .\\.venv3.14\\Scripts\\python.exe demo/chat/scenarios/nlq/backend_check.py

The backend module is loaded directly by path, so the check does not depend
on the other scenarios in the same directory, and a fake handler captures the
JSON response the real server would send.
"""

from __future__ import annotations

import importlib.util
import io
import json
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
DEMO = HERE.parents[2]
if str(DEMO) not in sys.path:
    sys.path.insert(0, str(DEMO))


class FakeHandler:
    """The minimal handler interface the JSON helpers use."""

    def __init__(self) -> None:
        self.wfile = io.BytesIO()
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
    """The assertions: project list, project parameter, 404s and routing."""

    def __init__(self) -> None:
        spec = importlib.util.spec_from_file_location("nlq_backend", HERE / "backend.py")
        assert spec is not None and spec.loader is not None
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.backend = module.NlqBackend()
        self.checks = 0

    def run(self) -> None:
        self.check_projects()
        self.check_project_parameter()
        self.check_unknown_project()
        self.check_routing()
        print(f"ok: {self.checks} checks passed")

    # ---- helpers ------------------------------------------------------------
    def get(self, path: str, query: dict[str, list[str]] | None = None) -> FakeHandler:
        handler = FakeHandler()
        assert self.backend.handle_get(handler, path, query or {}) is True
        return handler

    def expect(self, actual: Any, expected: Any) -> None:
        assert actual == expected, f"expected {expected!r}, got {actual!r}"
        self.checks += 1

    # ---- checks -------------------------------------------------------------
    def check_projects(self) -> None:
        handler = self.get("/projects")
        self.expect(handler.status, 200)
        body = handler.payload()
        self.expect(
            [item["id"] for item in body["projects"]],
            ["analytics-prod", "billing-prod", "support-prod"],
        )
        self.expect(body["default"], "analytics-prod")
        self.expect([len(item["savedQueries"]) for item in body["projects"]], [2, 2, 3])
        self.expect([item["executions"] for item in body["projects"]], [3, 3, 3])

    def check_project_parameter(self) -> None:
        expected_queries = {
            "analytics-prod": ["quarterly-failures", "provider-health"],
            "billing-prod": ["monthly-revenue", "refund-backlog"],
            "support-prod": ["ticket-volume", "sla-breaches", "csat-summary"],
        }
        for project_id, queries in expected_queries.items():
            executions = self.get("/executions", {"project": [project_id]})
            self.expect(executions.status, 200)
            body = executions.payload()
            self.expect(body["project"], project_id)
            self.expect(len(body["executions"]), 3)
            self.expect({row["readOnly"] for row in body["executions"]}, {True})
            saved = self.get("/saved-queries", {"project": [project_id]}).payload()
            self.expect(saved["savedQueries"], queries)
            result = self.get("/result", {"project": [project_id]}).payload()
            self.expect(len(result["result"]["columnKeys"]), 3)
            self.expect(len(result["result"]["rows"]), 3)
            self.expect(result["result"]["captionKey"].startswith("nlq.project."), True)

    def check_unknown_project(self) -> None:
        for path in ("/executions", "/saved-queries", "/result"):
            handler = self.get(path, {"project": ["nope"]})
            self.expect(handler.status, 404)
            self.expect(handler.payload(), {"error": "unknown_project"})
        self.expect(self.get("/result", {"project": [""]}).status, 404)
        self.expect(self.get("/executions", {"project": ["../../etc"]}).status, 404)

    def check_routing(self) -> None:
        self.expect(self.get("/executions").payload()["project"], "analytics-prod")
        self.expect(
            self.get("/executions", {"project": ["billing-prod", "nope"]}).payload()["project"],
            "billing-prod",
        )
        self.expect(self.get("/missing").status, 404)
        self.expect(self.get("/projects/").status, 200)


if __name__ == "__main__":
    BackendCheck().run()
