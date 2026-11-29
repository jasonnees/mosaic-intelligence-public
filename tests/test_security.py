import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("security_check", ROOT / "scripts/security_check.py")
security = importlib.util.module_from_spec(spec)
spec.loader.exec_module(security)


def test_security_headers_reject_unsafe_script_policy():
    headers = security.header_config(ROOT / "web/_headers")
    assert security.check_headers(headers) == []
    headers["content-security-policy"] = headers["content-security-policy"].replace("script-src 'self'", "script-src 'self' 'unsafe-eval'")
    assert "csp:script-src" in security.check_headers(headers)


def test_secret_matches_never_echo_value(tmp_path):
    secret = "test-secret-do-not-disclose-0123456789"
    (tmp_path / "payload.json").write_text(json.dumps({"key": secret}))
    findings = security.published_secret_findings(tmp_path, {"FRED_API_KEY": secret})
    assert findings == [{"path": "payload.json", "rule": "runtime-secret-value"}]
    assert secret not in json.dumps(findings)


def test_known_token_pattern_and_private_file(tmp_path):
    (tmp_path / "credentials.json").write_text(json.dumps({"token": "ghp_" + "a" * 36}))
    (tmp_path / ".env").write_text("PRIVATE=not-for-web")
    findings = security.published_secret_findings(tmp_path, {})
    assert {f["rule"] for f in findings} == {"github-token", "private-file-in-web-root"}


def test_placeholder_env_is_not_a_leak(tmp_path):
    (tmp_path / "notes.txt").write_text("FRED_API_KEY=your_api_key_here")
    assert security.published_secret_findings(tmp_path, {"FRED_API_KEY": "your_api_key_here"}) == []


def test_published_symlink_rejected(tmp_path):
    (tmp_path / "link.json").symlink_to("/tmp/private-does-not-exist")
    assert security.published_secret_findings(tmp_path, {}) == [{"path": "link.json", "rule": "published-symlink"}]


def test_external_and_inline_scripts_detected():
    parser = security.HTMLSecurity()
    parser.feed('<script src="//evil.invalid/code.js"></script><script>run()</script><button onclick="run()">X</button>')
    assert len(parser.external_scripts) == 1
    assert parser.inline_scripts == 1
    assert parser.inline_handlers == 1


def test_local_modules_are_allowed():
    parser = security.HTMLSecurity()
    parser.feed('<script src="/assets/chart.js" defer></script><script type="module" src="/js/app.js"></script>')
    assert parser.external_scripts == []
    assert parser.inline_scripts == 0
    assert parser.inline_handlers == 0


def test_remote_requires_https_and_never_echoes_credentials():
    result = security.remote_checks("https://user:secret@example.invalid/")
    assert result[0]["status"] == "FAIL"
    assert "secret" not in json.dumps(result)
    assert security.remote_checks("http://example.invalid")[0]["status"] == "FAIL"


def test_network_failure_is_not_a_pass():
    def broken(*args, **kwargs):
        raise OSError("failure with private detail")
    result = security.remote_checks("https://example.invalid", opener=broken)
    assert result[0]["status"] == "FAIL"
    assert "private detail" not in json.dumps(result)


def test_no_site_url_is_explicitly_unverified():
    result = security.report(ROOT, environ={})
    assert next(g for g in result["gates"] if g["id"] == "SEC-08")["status"] == "WARN"


def test_vendor_digest_matches_bundled_source():
    result = security.static_checks(ROOT, environ={})
    assert next(g for g in result if g["id"] == "SEC-04")["status"] == "PASS"
