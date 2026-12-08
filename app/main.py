"""localseat placeholder server.

동업자가 실제 앱 코드를 올리면 이 파일(과 Dockerfile)을 통째로 바꿔도 됩니다.
지켜야 할 약속은 README의 "배포 계약" 하나뿐입니다:
컨테이너 안 8000번 포트에서 HTTP를 받고, GET /api/health 가 200을 돌려줄 것.
"""

import json
import os
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("APP_PORT", "8000"))
GIT_SHA = os.environ.get("LOCALSEAT_GIT_SHA", "")

PAGE = """<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>localseat</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 0; min-height: 100vh;
         display: grid; place-items: center; background: #f6f5f2; color: #222; }
  main { padding: 24px; text-align: center; }
  h1 { margin: 0 0 8px; font-size: 28px; }
  p { margin: 4px 0; color: #555; }
  code { background: #e9e7e1; padding: 2px 6px; border-radius: 4px; }
</style>
</head>
<body>
<main>
  <h1>localseat</h1>
  <p>인프라 준비 완료. 실제 서비스 코드가 곧 올라옵니다.</p>
  <p><code>/api/health</code> 로 상태를 확인할 수 있습니다.</p>
</main>
</body>
</html>
"""


class Handler(BaseHTTPRequestHandler):
    server_version = "localseat-placeholder"

    def _send(self, status, body, content_type):
        data = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/health":
            payload = {
                "status": "ok",
                "service": "localseat",
                "version": GIT_SHA[:7] or "dev",
                "time": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            }
            self._send(200, json.dumps(payload), "application/json; charset=utf-8")
        elif path == "/":
            self._send(200, PAGE, "text/html; charset=utf-8")
        else:
            self._send(404, json.dumps({"error": "not found"}), "application/json; charset=utf-8")

    do_HEAD = do_GET

    def log_message(self, fmt, *args):  # one line per request to stdout (docker logs)
        print("%s - %s" % (self.address_string(), fmt % args), flush=True)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"localseat placeholder listening on :{PORT}", flush=True)
    server.serve_forever()
