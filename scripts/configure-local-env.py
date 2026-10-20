#!/usr/bin/env python3
"""
Fill a local `.env` with the settings needed to talk to the Compose data tier.

Idempotent: safe to re-run. Only fills in what is missing, and rewrites the two
placeholder URLs that did not match the Compose service credentials.

  docker compose up -d kafka          # host-facing broker on :29092
  python scripts/configure-local-env.py
  pnpm dev                            # API now uses the Kafka transport

The Compose network publishes Kafka twice on purpose: `kafka:9092` for other
containers and `localhost:29092` for host processes like `pnpm dev`.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

SECTION_HEADER = "# LOCAL BROKERS — matches docker-compose.yml (see the ports there)."

# Appended only if absent. Keep in sync with RedisDriver / message-bus.ts.
SECTION = f"""{SECTION_HEADER}
# Message-bus transport: memory | redis | kafka | rabbitmq.
# `memory` silently falls back to an in-process bus, so it looks connected while
# nothing is actually shared between nodes.
OPTIMUS_MESSAGE_TRANSPORT=kafka

# Kafka. 29092 is the listener published for the host; containers use kafka:9092.
# A wrong broker list degrades the bus to the in-process transport after
# OPTIMUS_BUS_CONNECT_TIMEOUT, so give the first connect room to succeed.
KAFKA_BROKERS=localhost:29092
KAFKA_CLIENT_ID=optimus-api
OPTIMUS_BUS_CONNECT_TIMEOUT=15000

# RabbitMQ (used only when OPTIMUS_MESSAGE_TRANSPORT=rabbitmq).
RABBITMQ_URL=amqp://optimus:optimus@localhost:5672

# Fast failures while a container is not running. The drivers fall back to their
# in-process shims, so a few seconds of timeout during `pnpm dev` is wasted
# startup time; production overrides these. (`DATABASE_CONNECT_TIMEOUT` is
# already set in the PostgreSQL section above.)
REDIS_CONNECT_TIMEOUT=1000
"""

# (pattern, replacement) applied in place to the existing file.
IN_PLACE = [
    # Compose defaults: user/password/database are all `optimus`.
    (
        re.compile(r"^DATABASE_URL=postgresql://localhost:5432/\S+[ \t]*$", re.MULTILINE),
        "DATABASE_URL=postgresql://optimus:optimus@localhost:5432/optimus  # matches docker-compose",
    ),
    (
        re.compile(r"^REDIS_URL=redis://localhost:6379[ \t]*$", re.MULTILINE),
        "REDIS_URL=redis://localhost:6379  # `docker compose up -d redis`",
    ),
]


def main() -> int:
    env = Path(sys.argv[1] if len(sys.argv) > 1 else ".env")
    if not env.exists():
        print(f"skip: {env} not found (copy .env.example first)")
        return 1

    text = env.read_text(encoding="utf-8")

    for pattern, replacement in IN_PLACE:
        text, count = pattern.subn(replacement, text)
        if count:
            print(f"rewrote: {pattern.pattern}")

    if SECTION_HEADER not in text and "OPTIMUS_MESSAGE_TRANSPORT=" not in text:
        if not text.endswith("\n"):
            text += "\n"
        text += f"\n# {'-' * 74}\n{SECTION}\n"
        print("appended: local broker section")
    else:
        print("local broker section already present")

    env.write_text(text, encoding="utf-8")
    print(f"updated {env}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
