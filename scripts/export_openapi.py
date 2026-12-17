"""Izvoz OpenAPI sheme REST API-ja za tipove dashboarda (web/src/api/openapi.json).

Shema se izvodi iz same aplikacije (zrakhr.api), bez pokrenutog poslužitelja i bez podataka. Iz
nje naredba npm run api:types u mapi web/ generira TypeScript tipove (src/api/schema.d.ts), pa
nakon svake promjene API-ja treba pokrenuti obje naredbe.

Pokretanje iz korijena repozitorija, s aktiviranim venvom:
    python scripts/export_openapi.py
"""

import argparse
import json
import sys
import tempfile
from pathlib import Path
from typing import Any

from zrakhr.api import create_app

DEFAULT_OUT = Path("web/src/api/openapi.json")


def build_schema() -> dict[str, Any]:
    """OpenAPI shema aplikacije; aplikacija se za to stvara nad praznom privremenom bazom."""
    with tempfile.TemporaryDirectory() as tmp:
        return create_app(Path(tmp) / "zrakhr.db").openapi()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Izvoz OpenAPI sheme REST API-ja za dashboard.")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help=f"izlazna datoteka (zadano: {DEFAULT_OUT})")
    args = parser.parse_args(argv)

    schema = build_schema()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(schema, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"OpenAPI shema: {len(schema['paths'])} putanja u {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
