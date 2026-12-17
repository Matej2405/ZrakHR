# REST API i prikupljanje podataka na poslužitelju (fly.toml): zrakhr serve i cron s istom skriptom
# scripts/collect.sh kao u GitHub Actionsu. Baza i sirovi odgovori su na trajnom disku /data.
FROM python:3.13-slim

# git za arhivu iz grane data, tzdata za Europe/Zagreb u DHMZ kolektoru, curl za supercronic
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl git tzdata \
    && rm -rf /var/lib/apt/lists/*

# supercronic: cron za kontejnere; poslove pokreće s okolinom kontejnera, a njihov ispis ide u log stroja
ARG SUPERCRONIC_VERSION=v0.2.52
ARG SUPERCRONIC_SHA256=e618162b8c48b42027460defcfebf68349011c99c65e263a9965623a035be48f
RUN curl -fsSLo /usr/local/bin/supercronic \
        "https://github.com/aptible/supercronic/releases/download/${SUPERCRONIC_VERSION}/supercronic-linux-amd64" \
    && echo "${SUPERCRONIC_SHA256}  /usr/local/bin/supercronic" | sha256sum -c - \
    && chmod +x /usr/local/bin/supercronic

WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY pyproject.toml ./
COPY src ./src
RUN pip install --no-cache-dir --no-deps .
COPY scripts ./scripts
COPY deploy ./deploy

EXPOSE 8080
CMD ["deploy/start.sh"]
