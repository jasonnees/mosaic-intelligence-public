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
        if not line.startswith((" ", "\t")):
            pattern = line.strip()
        elif pattern and line.strip().startswith("! "):
            rules.append((pattern, line.strip()[2:].strip(), None))
        elif pattern and ":" in line:
            key, value = line.strip().split(":", 1)
            rules.append((pattern, key, value.strip()))
    return rules


def effective_headers(path):
    headers = {}
    for pattern, key, value in header_rules():
        if fnmatchcase(path, pattern):
            if value is None:
                headers.pop(key.lower(), None)
            else:
                previous = headers.get(key.lower())
                headers[key.lower()] = (key, f"{previous[1]}, {value}" if previous else value)
    return dict(headers.values())


class PreviewServer(ThreadingHTTPServer):
    # Concurrent desktop and mobile module imports can exceed the default
    # five pending sockets before the local server has accepted the burst.
    request_queue_size = 64


class PreviewHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)

    def end_headers(self):
        path = urlsplit(self.path).path
        for key, value in effective_headers(path).items():
            self.send_header(key, value)
        super().end_headers()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()
    server = PreviewServer(("127.0.0.1", args.port), PreviewHandler)
    print(f"Mosaic Income preview: http://127.0.0.1:{args.port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
