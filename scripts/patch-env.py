#!/usr/bin/env python3
"""
One-off migration for a local `.env` written before the same-origin auth work.

The repo ships `.env.example`; a developer's `.env` is git-ignored, so this
script patches it in place rather than asking anyone to hand-edit:

  * `CORS_ORIGIN=*`            -> empty (reflect Origin). A literal `*` is
                                  rejected by browsers on credentialed requests.
  * `NEXT_PUBLIC_API_URL=...`  -> commented out. The browser now calls
                                  `/api/v1/*` on its own origin and the Next
                                  server proxies to ORCHESTRATOR_URL.
  * `OPTIMUS_COOKIE_SECURE=true` -> `auto`, so a plain-HTTP LAN origin is not
                                  silently stripped of its session cookie.

Safe to delete after running; it is a no-op if the replacements are absent.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

REPLACEMENTS = [
    (
        re.compile(r"^CORS_ORIGIN=\*[ \t]*(#.*)?$", re.MULTILINE),
        "# empty or * reflects the request Origin (required with credential cookies);\n"
        "# comma-separate an allowlist in production.\n"
        "CORS_ORIGIN=",
    ),
    (
        re.compile(r"^NEXT_PUBLIC_API_URL=(?!\s*$).*$", re.MULTILINE),
        "# Unset on purpose: the browser calls /api/v1/* on its own origin and the\n"
        "# Next server proxies to ORCHESTRATOR_URL (no CORS, no cross-port cookies).\n"
        "# Set this only if the frontend must call a separate API origin.\n"
        "# NEXT_PUBLIC_API_URL=http://localhost:3100",
    ),
    (
        re.compile(r"^OPTIMUS_COOKIE_SECURE=(?!auto$).*$", re.MULTILINE),
        "# auto = Secure only over HTTPS (recommended). `always` forces it, `never`\n"
        "# disables it. A forced-Secure cookie is silently dropped by the browser over\n"
        "# plain HTTP on a LAN IP, which looks like sign-in succeeding then bouncing\n"
        "# back to /login.\n"
        "OPTIMUS_COOKIE_SECURE=auto",
    ),
]


def main() -> int:
    env = Path(sys.argv[1] if len(sys.argv) > 1 else ".env")
    if not env.exists():
        print(f"skip: {env} not found")
        return 0

    text = env.read_text(encoding="utf-8")
    total = 0
    for pattern, replacement in REPLACEMENTS:
        text, count = pattern.subn(replacement, text)
        total += count
        print(f"{pattern.pattern!r}: {count} replacement(s)")

    if total == 0:
        print("nothing to do")
        return 0

    # Keep a one-time backup next to the original. Build the name explicitly:
    # `Path('.env').with_suffix('.bak')` is surprising for dotfiles.
    backup = env.parent / (env.name + ".bak")
    if not backup.exists():
        backup.write_text(env.read_text(encoding="utf-8"), encoding="utf-8")
        print(f"backup written to {backup}")

    env.write_text(text, encoding="utf-8")
    print(f"updated {env}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
