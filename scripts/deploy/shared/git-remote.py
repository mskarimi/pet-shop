#!/usr/bin/env python3
"""Validate and canonicalize supported Application deployment Git remotes."""
from __future__ import annotations

import argparse
import re
import sys
from urllib.parse import urlsplit, urlunsplit

SCP_REMOTE = re.compile(r"git@(?P<host>[^@:/?#\s]+):(?P<path>[^/\s?#][^\s?#]+)$")


def canonical_https_remote(value: str, deployment_input: bool) -> str:
    if not value or any(char.isspace() for char in value):
        raise ValueError
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError as error:
        raise ValueError from error
    if parsed.scheme != "https" or not parsed.hostname or not parsed.path or parsed.path == "/" or (port is not None and not 1 <= port <= 65535):
        raise ValueError
    if deployment_input and not parsed.username:
        raise ValueError
    host = parsed.hostname
    if ":" in host:
        host = f"[{host}]"
    authority = host if port is None else f"{host}:{port}"
    return urlunsplit(("https", authority, parsed.path, "", ""))


def canonical_ssh_remote(value: str) -> str:
    if not value or any(char.isspace() for char in value) or "?" in value or "#" in value:
        raise ValueError
    scp = SCP_REMOTE.fullmatch(value)
    if scp:
        return f"ssh://git@{scp.group('host')}/{scp.group('path')}"
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError as error:
        raise ValueError from error
    if (
        parsed.scheme != "ssh"
        or parsed.username != "git"
        or parsed.password is not None
        or not parsed.hostname
        or not parsed.path
        or parsed.path == "/"
        or (port is not None and not 1 <= port <= 65535)
    ):
        raise ValueError
    host = parsed.hostname
    if ":" in host:
        host = f"[{host}]"
    authority = f"git@{host}" if port is None else f"git@{host}:{port}"
    return urlunsplit(("ssh", authority, parsed.path, "", ""))


def canonical_remote(value: str, deployment_input: bool) -> str:
    if value.startswith("git@"):
        return canonical_ssh_remote(value)
    try:
        scheme = urlsplit(value).scheme
    except ValueError as error:
        raise ValueError from error
    if scheme == "https":
        return canonical_https_remote(value, deployment_input)
    if scheme == "ssh":
        return canonical_ssh_remote(value)
    raise ValueError


def main() -> int:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--sanitize", action="store_true")
    parser.add_argument("--validate", action="store_true")
    parser.add_argument("url")
    args = parser.parse_args()
    if args.sanitize == args.validate:
        return 1
    try:
        canonical = canonical_remote(args.url, args.sanitize)
        if args.validate and args.url != canonical:
            raise ValueError
    except ValueError:
        return 1
    if args.sanitize:
        sys.stdout.write(canonical + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
