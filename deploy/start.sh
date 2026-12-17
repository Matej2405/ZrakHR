#!/usr/bin/env bash
# Pokretanje na poslužitelju (Dockerfile, fly.toml): pri prvom pokretanju povijest iz grane data ide
# u bazu, a zatim se pokreću raspored prikupljanja (deploy/crontab) i REST API nad bazom na /data.
set -euo pipefail

data=/data
archive="$data/archive"

# Uvoz cijele arhive traje oko minutu, pa ide u pozadini, da API odmah odgovara i provjera zdravlja
# prođe. Oznaka .imported čuva da se arhiva ne uvozi pri svakom pokretanju; dok je nema (npr. uvoz
# nije uspio), sljedeće pokretanje pokušava ponovno.
if [[ ! -f "$data/.imported" ]]; then
  (
    # Klon nastaje u privremenoj mapi i ime arhive dobiva tek kad je potpun, pa se prekinuti klon
    # ne uvozi kao arhiva, nego se pri sljedećem pokretanju klonira ponovno
    if [[ ! -d "$archive" ]]; then
      rm -rf "$archive.tmp"
      git clone --quiet --depth 1 --single-branch --branch data https://github.com/Matej2405/ZrakHR.git "$archive.tmp"
      mv "$archive.tmp" "$archive"
    fi
    python -m zrakhr import --raw-dir "$archive/raw" --db "$data/zrakhr.db" && touch "$data/.imported"
  ) &
fi

supercronic /app/deploy/crontab &
exec python -m zrakhr serve --host 0.0.0.0 --port 8080 --db "$data/zrakhr.db" --raw-dir "$data/raw"
