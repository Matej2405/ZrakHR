"""Testovi HTTP dohvata s ponavljanjem (HttpSource), bez mreže."""

import logging

import pytest
import requests

from zrakhr.collectors import HttpSource


class Source(HttpSource):
    source = "test"


class FakeResponse:
    """Odgovor s odabranim HTTP statusom."""

    def __init__(self, status_code: int, text: str = "") -> None:
        self.status_code = status_code
        self.content = b"<ok/>"
        self.text = text

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise requests.HTTPError(f"HTTP {self.status_code}", response=self)  # type: ignore[arg-type]


def test_temporary_errors_are_retried_until_success(monkeypatch: pytest.MonkeyPatch) -> None:
    """Mrežna greška se ponavlja, a treći pokušaj uspijeva."""
    calls: list[str] = []

    def flaky_get(url: str, **_: object) -> FakeResponse:
        calls.append(url)
        if len(calls) < 3:
            raise requests.ConnectionError("mreža nije dostupna")
        return FakeResponse(200)

    monkeypatch.setattr(requests, "get", flaky_get)

    result = Source(retries=3, backoff=0)._get("https://example.org", None, lambda r: r.content)

    assert result == b"<ok/>"
    assert len(calls) == 3


def test_client_error_is_not_retried(monkeypatch: pytest.MonkeyPatch) -> None:
    """HTTP 404 se ne popravlja ponavljanjem, pa se greška javlja odmah."""
    calls: list[str] = []

    def missing_get(url: str, **_: object) -> FakeResponse:
        calls.append(url)
        return FakeResponse(404)

    monkeypatch.setattr(requests, "get", missing_get)

    with pytest.raises(requests.HTTPError):
        Source(retries=3, backoff=0)._get("https://example.org", None, lambda r: r.content)
    assert len(calls) == 1


def test_rate_limit_reason_is_logged(monkeypatch: pytest.MonkeyPatch,
                                     caplog: pytest.LogCaptureFixture) -> None:
    """Kod HTTP 429 log prenosi razlog iz odgovora, jer izvor u njemu navodi koji je limit premašen."""
    reason = '{"error":true,"reason":"Hourly API request limit exceeded. Please try again in the next hour."}'
    monkeypatch.setattr(requests, "get", lambda url, **_: FakeResponse(429, text=reason))

    with caplog.at_level(logging.WARNING), pytest.raises(requests.HTTPError):
        Source(retries=2, backoff=0)._get("https://example.org", None, lambda r: r.content)

    assert [r.levelname for r in caplog.records] == ["WARNING", "ERROR"]
    assert all("Hourly API request limit exceeded" in r.getMessage() for r in caplog.records)
