"""Testovi izvoza OpenAPI sheme za tipove dashboarda (scripts/export_openapi.py)."""

import json
from pathlib import Path

from export_openapi import main


def test_schema_is_written_without_a_running_server(tmp_path: Path) -> None:
    """Shema nastaje iz same aplikacije i sadrži rute koje dashboard koristi, uz token za backfill."""
    out = tmp_path / "openapi.json"

    assert main(["--out", str(out)]) == 0

    schema = json.loads(out.read_text(encoding="utf-8"))
    assert {"/stations", "/cities", "/measurements", "/events", "/backfill"} <= set(schema["paths"])
    assert "HTTPBearer" in schema["components"]["securitySchemes"]
