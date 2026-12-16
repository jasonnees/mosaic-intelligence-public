from scripts import preview
from scripts.security_check import check_headers


def test_mutable_data_disables_cache_without_losing_security():
    for path in ("/data/catalog.json", "/data/series/DGORDER.json"):
        headers = preview.effective_headers(path)
        assert headers["Cache-Control"] == "no-store, no-transform"
        assert check_headers(headers) == []


def test_non_data_caching_and_security_unchanged():
    for path, expected in (
        ("/", "public, max-age=0, must-revalidate, no-transform"),
        ("/assets/plotly.min.js", "public, max-age=86400, no-transform"),
    ):
        headers = preview.effective_headers(path)
        assert headers["Cache-Control"] == expected
        assert check_headers(headers) == []


def test_preview_joins_matching_headers_until_explicit_detach(monkeypatch):
    monkeypatch.setattr(preview, "header_rules", lambda: [
        ("/*", "Cache-Control", "public"),
        ("/data/*", "cache-control", "no-cache"),
        ("/data/series/*", "CACHE-CONTROL", None),
        ("/data/series/*", "Cache-Control", "no-store"),
    ])
    assert preview.effective_headers("/data/catalog.json") == {"cache-control": "public, no-cache"}
    assert preview.effective_headers("/data/series/DGORDER.json") == {"Cache-Control": "no-store"}
