#!/usr/bin/env python3
"""Local-only static preview with the site's checked-in browser header policy."""
import argparse
from fnmatch import fnmatchcase
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

WEB = Path(__file__).resolve().parents[1] / "web"


def header_rules():
    rules, pattern = [], None
    for line in (WEB / "_headers").read_text().splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line.startswith(" "):
            pattern = line.strip()
        elif pattern and ":" in line:
            key, value = line.strip().split(":", 1)
            rules.append((pattern, key, value.strip()))
    return rules


class PreviewHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)

    def end_headers(self):
        path = urlsplit(self.path).path
        for pattern, key, value in header_rules():
            if fnmatchcase(path, pattern):
                self.send_header(key, value)
        super().end_headers()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), PreviewHandler)
    print(f"Mosaic Income preview: http://127.0.0.1:{args.port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
