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
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
HOST = "127.0.0.1"
PORT = 8765
CHUNK_DELAY_SECONDS = 0.03

ANSWER = (
    "合并重叠区间的做法是：先按起点排序，再依次扫描，当前区间的起点不超过已合并区间的终点时就合并，"
    "否则追加新区间。\n\n"
    "def merge_intervals(intervals):\n"
    "    if not intervals:\n"
    "        return []\n"
    "    intervals.sort(key=lambda item: item[0])\n"
    "    merged = [list(intervals[0])]\n"
    "    for start, end in intervals[1:]:\n"
    "        if start <= merged[-1][1]:\n"
    "            merged[-1][1] = max(merged[-1][1], end)\n"
    "        else:\n"
    "            merged.append([start, end])\n"
    "    return merged\n\n"
    "时间复杂度 O(n log n)，主要来自排序；空间 O(n)。"
)
ARTIFACT = ANSWER[ANSWER.index("def merge_intervals") :]


class DemoHandler(BaseHTTPRequestHandler):
    """Static files under the repository root, plus ``/demo/stream``."""

    server_version = "agentplane-webui-demo"

    def do_GET(self) -> None:  # noqa: N802 - http.server's method name
        path = urlparse(self.path).path
        if path == "/demo/health":
            self.send_json({"status": "ok", "sse": True})
            return
        if path == "/demo/stream":
            self.stream()
            return
        self.serve_static(path)

    def send_json(self, payload: dict[str, object]) -> None:
        body = json.dumps(payload).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def stream(self) -> None:
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()
        for index in range(0, len(ANSWER), 3):
            chunk = ANSWER[index : index + 3]
            payload = json.dumps({"delta": chunk}, ensure_ascii=False)
            self.write_event("delta", payload)
            time.sleep(CHUNK_DELAY_SECONDS)
        self.write_event("artifact", json.dumps({"code": ARTIFACT}, ensure_ascii=False))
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


class DemoServer:
    """The threaded HTTP server the demo runs on."""

    @classmethod
    def create(cls, host: str = HOST, port: int = PORT) -> ThreadingHTTPServer:
        return ThreadingHTTPServer((host, port), DemoHandler)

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
