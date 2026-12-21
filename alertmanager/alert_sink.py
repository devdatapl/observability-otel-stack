"""Minimal webhook receiver that prints Alertmanager notifications to stdout."""

import json
from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):  # noqa: N802 (http.server naming)
        length = int(self.headers.get("Content-Length", 0))
        payload = json.loads(self.rfile.read(length) or b"{}")
        for alert in payload.get("alerts", []):
            print(
                json.dumps(
                    {
                        "channel": self.path.strip("/"),
                        "status": alert.get("status"),
                        "alertname": alert.get("labels", {}).get("alertname"),
                        "severity": alert.get("labels", {}).get("severity"),
                        "summary": alert.get("annotations", {}).get("summary"),
                    }
                ),
                flush=True,
            )
        self.send_response(200)
        self.end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    HTTPServer(("0.0.0.0", 8080), Handler).serve_forever()  # noqa: S104
