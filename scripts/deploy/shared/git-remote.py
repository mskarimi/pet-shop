#!/usr/bin/env python3
"""Validate and canonicalize supported Application deployment Git remotes."""
from __future__ import annotations

import argparse
import sys
from urllib.parse import urlsplit, urlunsplit


def canonical_https_remote(value: str) -> str:
    if not value or any(char.isspace() for char in value):
        raise ValueError
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError as error:
        raise ValueError from error
    if parsed.scheme != "https" or not parsed.hostname or not parsed.path or parsed.path == "/":
        raise ValueError
    host = parsed.hostname
    if ":" in host:
        host = f"[{host}]"
    authority = host if port is None else f"{host}:{port}"
    return urlunsplit(("https", authority, parsed.path, "", ""))


def main() -> int:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--sanitize", action="store_true")
    parser.add_argument("--validate", action="store_true")
    parser.add_argument("url")
    args = parser.parse_args()
    if args.sanitize == args.validate:
        return 1
    try:
        canonical = canonical_https_remote(args.url)
        if args.validate and args.url != canonical:
            raise ValueError
    except ValueError:
        return 1
    if args.sanitize:
        sys.stdout.write(canonical + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
