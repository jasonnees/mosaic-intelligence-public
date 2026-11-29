"""Read-only checks for the publishable site. Never prints candidate secret values.

This is a release/maintenance gate, not a penetration test or a guarantee of security.
Only web/ is scanned for accidental publication; private build configuration may
legitimately contain secret names, never their values in a committed file.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
APPROVED_VENDOR = {
    "assets/plotly.min.js": {
        "version": "4.1.1",
        "sha256": "3b6e15d45dbb7fca5bd2094291e961ddc5472cd887009e6009a56dab668d721f",
    },
}
REQUIRED_HEADERS = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
}
SECRET_PATTERNS = {
    "aws-access-key": re.compile(r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b"),
    "github-token": re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b"),
    "private-key": re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"),
    "literal-api-key": re.compile(r'''(?i)(?:api[_-]?key|client[_-]?secret|access[_-]?token)["']?\s*[:=]\s*["']([A-Za-z0-9_\-]{24,})["']'''),
    "query-api-key": re.compile(r"(?i)[?&](?:api_key|apikey|access_token)=([A-Za-z0-9_\-]{24,})"),
}
TEXT_SUFFIXES = {".js", ".mjs", ".html", ".css", ".json", ".txt", ".xml", ".svg", ".map", ".csv"}


def gate(code, status, message, **evidence):
    return {"id": code, "status": status, "message": message, **evidence}


def csp_problems(value):
    directives = {}
    for item in value.split(";"):
        bits = item.strip().split()
        if bits:
            directives[bits[0].lower()] = bits[1:]
    problems = []
    for name, required in {"default-src": ["'self'"], "script-src": ["'self'"],
                           "object-src": ["'none'"], "base-uri": ["'self'"],
                           "frame-ancestors": ["'none'"], "connect-src": ["'self'"],
                           "form-action": ["'self'"]}.items():
        if directives.get(name) != required:
            problems.append(name)
    return problems


def check_headers(headers):
    normalized = {key.lower(): value.strip() for key, value in headers.items()}
    bad = [key for key, value in REQUIRED_HEADERS.items() if normalized.get(key) != value]
    bad.extend("csp:" + name for name in csp_problems(normalized.get("content-security-policy", "")))
    return bad


def header_config(path):
    headers = {}
    current = None
    for line in path.read_text().splitlines():
        if not line or line.lstrip().startswith("#"):
            continue
        if not line.startswith((" ", "\t")):
            current = line.strip()
        elif current == "/*" and ":" in line:
            key, value = line.strip().split(":", 1)
            headers[key.lower()] = value.strip()
    return headers


class HTMLSecurity(HTMLParser):
    def __init__(self):
        super().__init__()
        self.external_scripts = []
        self.inline_scripts = 0
        self.inline_handlers = 0
        self.in_script = False
        self.script_has_src = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self.inline_handlers += sum(key.lower().startswith("on") for key in attrs)
        if tag == "script":
            self.in_script = True
            self.script_has_src = bool(attrs.get("src"))
            source = attrs.get("src", "")
            parsed = urllib.parse.urlsplit(source)
            if parsed.scheme or parsed.netloc or source.startswith("//"):
                self.external_scripts.append(source)

    def handle_endtag(self, tag):
        if tag == "script":
            self.in_script = False

    def handle_data(self, data):
        if self.in_script and not self.script_has_src and data.strip():
            self.inline_scripts += 1


def published_secret_findings(web, environ=None):
    environ = os.environ if environ is None else environ
    values = [value for key, value in environ.items()
              if re.search(r"(?:API_KEY|TOKEN|SECRET|PASSWORD|PRIVATE_KEY)$", key, re.I)
              and len(value) >= 12 and value.strip() and value not in {"your_api_key_here"}]
    findings = []
    for path in sorted(web.rglob("*")):
        if path.is_symlink():
            findings.append({"path": str(path.relative_to(web)), "rule": "published-symlink"})
            continue
        if not path.is_file():
            continue
        name = str(path.relative_to(web))
        if path.name.startswith(".env") or path.suffix in {".pem", ".key", ".p12", ".pfx"}:
            findings.append({"path": name, "rule": "private-file-in-web-root"})
        if path.suffix not in TEXT_SUFFIXES and path.name not in {"_headers", "_redirects"}:
            continue
        content = path.read_text(errors="replace")
        for rule, pattern in SECRET_PATTERNS.items():
            if pattern.search(content):
                findings.append({"path": name, "rule": rule})
        if any(value in content for value in values):
            findings.append({"path": name, "rule": "runtime-secret-value"})
    return findings


def static_checks(root, environ=None):
    root = Path(root)
    web = root / "web"
    gates = []
    config = web / "_headers"
    missing = check_headers(header_config(config)) if config.exists() else ["_headers missing"]
    gates.append(gate("SEC-01", "FAIL" if missing else "PASS", "Browser security header policy", problems=missing))
    findings = published_secret_findings(web, environ)
    gates.append(gate("SEC-02", "FAIL" if findings else "PASS", "No detected credentials/private files in publishable assets", findings=findings))
    html_findings = []
    for file in web.rglob("*.html"):
        parser = HTMLSecurity()
        parser.feed(file.read_text())
        if parser.external_scripts or parser.inline_scripts or parser.inline_handlers:
            html_findings.append({"path": str(file.relative_to(web)),
                                  "external_script_count": len(parser.external_scripts),
                                  "inline_script_count": parser.inline_scripts,
                                  "inline_handler_count": parser.inline_handlers})
    if not (web / "index.html").exists():
        html_findings.append({"path": "index.html", "reason": "missing"})
    gates.append(gate("SEC-03", "FAIL" if html_findings else "PASS", "HTML loads only same-origin scripts and has no inline execution", findings=html_findings))
    vendor = []
    for name, metadata in APPROVED_VENDOR.items():
        path = web / name
        okay = path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == metadata["sha256"]
        vendor.append({"path": name, "version": metadata["version"], "matches_approved_digest": okay})
    gates.append(gate("SEC-04", "PASS" if all(v["matches_approved_digest"] for v in vendor) else "FAIL", "Vendored JavaScript matches reviewed baseline", assets=vendor))
    lock = root / "pnpm-lock.yaml"
    lock_text = lock.read_text() if lock.exists() else ""
    # Frozen install is authoritative for full resolution; this gate rejects absence
    # of integrity records and mutable/local package references before installation.
    issues = []
    if not lock_text or "integrity: sha512-" not in lock_text:
        issues.append("pnpm lock with package integrity is required")
    if re.search(r"(?:specifier|version):\s*(?:git\+|https?://|file:|link:)", lock_text):
        issues.append("nonregistry package reference needs explicit security review")
    gates.append(gate("SEC-05", "FAIL" if issues else "PASS", "JavaScript lockfile and registry integrity metadata", problems=issues))
    manifest = json.loads((root / "package.json").read_text())
    package_manager = manifest.get("packageManager", "")
    pinned_manager = bool(re.fullmatch(r"pnpm@\d+\.\d+\.\d+(?:\+sha\d+\..+)?", package_manager))
    gates.append(gate("SEC-06", "PASS" if pinned_manager else "WARN", "Package-manager version is pinned"))
    pylock = root / "requirements-lock.txt"
    if pylock.exists():
        requirements = [l.strip() for l in pylock.read_text().splitlines() if l.strip() and not l.lstrip().startswith("#")]
        pinned = bool(requirements) and all(re.fullmatch(r"[A-Za-z0-9_.-]+==[A-Za-z0-9_.+!-]+", line) for line in requirements)
        gates.append(gate("SEC-07", "PASS" if pinned else "FAIL", "Python runtime dependencies have exact reviewed versions"))
    else:
        gates.append(gate("SEC-07", "WARN", "Python lockfile absent; audits resolve ranges and do not reproduce a deployment"))
    return gates


def remote_checks(url, opener=urllib.request.urlopen):
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        return [gate("SEC-08", "FAIL", "SITE_URL must be an HTTPS origin without credentials, query, or fragment")]
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "MosaicIncome-SecurityMonitor/1.0"})
        with opener(request, timeout=20) as response:
            final = urllib.parse.urlsplit(response.url)
            if final.scheme != "https":
                return [gate("SEC-08", "FAIL", "Published site redirected away from HTTPS")]
            if final.hostname not in {parsed.hostname, "www." + parsed.hostname, parsed.hostname.removeprefix("www.")}:
                return [gate("SEC-08", "FAIL", "Published site redirected to an unexpected host")]
            missing = check_headers(response.headers)
            return [gate("SEC-08", "FAIL" if missing else "PASS", "Published HTTPS site serves required browser security headers", problems=missing)]
    except (urllib.error.URLError, OSError, ValueError):
        return [gate("SEC-08", "FAIL", "Published security policy could not be verified; network/TLS/request failure")]


def report(root, url=None, environ=None):
    gates = static_checks(root, environ)
    gates += remote_checks(url) if url else [gate("SEC-08", "WARN", "Published HTTPS headers not checked: SITE_URL is unset")]
    return {"schema": 1, "generated": datetime.now(timezone.utc).isoformat(),
            "status": "FAIL" if any(g["status"] == "FAIL" for g in gates) else "WARN" if any(g["status"] == "WARN" for g in gates) else "PASS",
            "gates": gates,
            "limitations": ["Pattern scans cannot detect every credential or application flaw.",
                            "Dependency vulnerability scans are separate CI steps; this report does not attest that they ran.",
                            "An approved vendor digest proves file integrity, not absence of vulnerabilities."]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--url", default=os.environ.get("SITE_URL"))
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = report(args.root, args.url)
    payload = json.dumps(result, indent=2)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(payload + "\n")
    print(payload)
    raise SystemExit(1 if result["status"] == "FAIL" else 0)
