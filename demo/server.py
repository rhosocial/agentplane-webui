# demo/server.py

"""Demo-only server: static files plus a scripted SSE stream.

No dependency outside the standard library, no model call. The stream replays a
fixed answer chunk by chunk with a small delay, so the browser sees a real
``text/event-stream`` typewriter instead of a JavaScript timer. The page falls
back to its local simulation when this server is not running.

Run from the repository root:

    .\\.venv3.14\\Scripts\\python.exe demo/server.py
    # then open http://127.0.0.1:8765/demo/index.html
"""

from __future__ import annotations

import json
import mimetypes
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from chat_backend import ChatBackend
from scenario_backend import JsonResponse, ScenarioRegistry

ROOT = Path(__file__).resolve().parents[1]
HOST = "127.0.0.1"
PORT = 8765
CHUNK_DELAY_SECONDS = 0.03


class DemoScript:
    """The configurable conversation demo.

    ``chat-script.json`` names the message keys and the locale catalogues hold
    the text, so changing the demo means editing those data files, never this
    server.
    """

    SCRIPT = ROOT / "demo" / "chat-script.json"
    LOCALES = ROOT / "demo" / "locales"
    FALLBACK = "zh-CN"

    @classmethod
    def configuration(cls) -> dict[str, object]:
        return json.loads(cls.SCRIPT.read_text(encoding="utf-8"))

    @classmethod
    def catalog(cls, language: str) -> dict[str, str]:
        path = cls.LOCALES / f"{language}.json"
        if not path.is_file():
            path = cls.LOCALES / f"{cls.FALLBACK}.json"
        return json.loads(path.read_text(encoding="utf-8"))

    @classmethod
    def text(cls, language: str, key: str) -> str:
        catalog = cls.catalog(language)
        if key in catalog:
            return catalog[key]
        return cls.catalog(cls.FALLBACK).get(key, key)

    @classmethod
    def answer(cls, language: str) -> str:
        message = cls.configuration().get("message", {})
        keys = message.get("answer", []) if isinstance(message, dict) else []
        return "\n\n".join(cls.text(language, str(key)) for key in keys)

    @classmethod
    def artifact(cls, language: str) -> tuple[str, str]:
        artifact = cls.configuration().get("artifact", {})
        versions = artifact.get("versions", []) if isinstance(artifact, dict) else []
        first = versions[0] if versions else {"id": "v3", "content": ""}
        return str(first.get("id", "v3")), cls.text(language, str(first.get("content", "")))


class DemoHandler(BaseHTTPRequestHandler):
    """Static files under the repository root, plus ``/demo/stream``."""

    server_version = "agentplane-webui-demo"
    protocol_version = "HTTP/1.1"

    def handle_one_request(self) -> None:
        """Keep-alive sockets closed by the client are normal, not errors."""
        try:
            super().handle_one_request()
        except (ConnectionError, TimeoutError):
            self.close_connection = True

    def do_GET(self) -> None:  # noqa: N802 - http.server's method name
        parsed = urlparse(self.path)
        path = parsed.path
        route = self.scenario_route(path)
        if route is not None:
            scenario, rest = route
            backend = self.scenario_registry().find(scenario)
            if backend is None:
                self.send_error(404)
                return
            backend.handle_get(self, rest, parse_qs(parsed.query))
            return
        if path.startswith("/chat/api/"):
            if self.chat_backend().handle_get(self, path):
                return
            self.send_error(404)
            return
        if path == "/demo/health":
            self.send_json({"status": "ok", "sse": True})
            return
        if path == "/demo/stream":
            language = parse_qs(parsed.query).get("lang", [DemoScript.FALLBACK])[0]
            self.stream(language)
            return
        self.serve_static(path)

    def do_POST(self) -> None:  # noqa: N802 - http.server's method name
        path = urlparse(self.path).path
        route = self.scenario_route(path)
        if route is not None:
            scenario, rest = route
            backend = self.scenario_registry().find(scenario)
            if backend is None:
                self.send_error(404)
                return
            payload = JsonResponse.read(self)
            if payload is None:
                JsonResponse.send(self, 400, {"error": "invalid_body"})
                return
            backend.handle_post(self, rest, payload)
            return
        if not path.startswith("/chat/api/"):
            self.send_error(404)
            return
        payload = ChatBackend.read_json(self)
        if payload is None:
            ChatBackend.send_json(self, 400, {"error": "invalid_body"})
            return
        self.chat_backend().handle_post(self, path, payload)

    def do_DELETE(self) -> None:  # noqa: N802 - http.server's method name
        path = urlparse(self.path).path
        if path.startswith("/chat/api/") and self.chat_backend().handle_delete(self, path):
            return
        self.send_error(404)

    @staticmethod
    def scenario_route(path: str) -> tuple[str, str] | None:
        """Split ``/scenarios/api/<id>/<rest>`` into its id and the rest."""
        parts = [part for part in path.split("/") if part]
        if len(parts) < 3 or parts[:2] != ["scenarios", "api"]:
            return None
        return parts[2], "/" + "/".join(parts[3:])

    def scenario_registry(self) -> ScenarioRegistry:
        """The per-scenario mock services owned by this server."""
        return self.server.scenarios  # type: ignore[attr-defined]

    def chat_backend(self) -> ChatBackend:
        """The chat backend owned by this server instance."""
        return self.server.chat  # type: ignore[attr-defined]

    def send_json(self, payload: dict[str, object]) -> None:
        body = json.dumps(payload).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def stream(self, language: str) -> None:
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("Content-Encoding", "identity")
        self.send_header("X-Accel-Buffering", "no")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True
        answer = DemoScript.answer(language)
        for index in range(0, len(answer), 3):
            chunk = answer[index : index + 3]
            payload = json.dumps({"delta": chunk}, ensure_ascii=False)
            self.write_event("delta", payload)
            time.sleep(CHUNK_DELAY_SECONDS)
        version, code = DemoScript.artifact(language)
        self.write_event(
            "artifact", json.dumps({"version": version, "code": code}, ensure_ascii=False)
        )
        self.write_event("done", "{}")

    def write_event(self, name: str, payload: str) -> None:
        message = f"event: {name}\ndata: {payload}\n\n".encode()
        self.wfile.write(message)
        self.wfile.flush()

    def serve_static(self, path: str) -> None:
        target = (ROOT / path.lstrip("/")).resolve()
        if target != ROOT and ROOT not in target.parents:
            self.send_error(404)
            return
        if target.is_dir():
            target = target / "index.html"
        if not target.is_file():
            self.send_error(404)
            return
        content_type = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        body = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        """Keep the demo console quiet; the browser devtools show requests."""


class DemoServer(ThreadingHTTPServer):
    """The threaded HTTP server the demo runs on, with the chat backend."""

    daemon_threads = True

    def __init__(self, address: tuple[str, int], handler: type[BaseHTTPRequestHandler]) -> None:
        super().__init__(address, handler)
        self.chat = ChatBackend()
        self.scenarios = ScenarioRegistry(ROOT / "demo" / "chat" / "scenarios")

    @classmethod
    def create(cls, host: str = HOST, port: int = PORT) -> DemoServer:
        return cls((host, port), DemoHandler)

    @classmethod
    def run(cls, host: str = HOST, port: int = PORT) -> None:
        server = cls.create(host, port)
        print(f"demo server on http://{host}:{port}/demo/index.html")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()


if __name__ == "__main__":
    DemoServer.run()
