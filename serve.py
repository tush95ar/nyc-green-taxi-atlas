#!/usr/bin/env python3
"""Serve the dashboard locally with caching disabled (so edits and rebuilt data show up on reload).

    python3 serve.py            # http://localhost:8765
    python3 serve.py 9000       # custom port
"""
import functools
import http.server
import os
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dashboard")


class NoCache(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".parquet": "application/octet-stream", ".json": "application/json"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    handler = functools.partial(NoCache, directory=ROOT)
    with http.server.ThreadingHTTPServer(("", PORT), handler) as httpd:
        print(f"Green Taxi Atlas → http://localhost:{PORT}", flush=True)
        httpd.serve_forever()
