#!/usr/bin/env python3
"""Literal, non-evaluating dotenv reader for protected deployment files."""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

KEY = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


def parse_value(value: str, file: Path, line: int) -> str:
    if not value:
        return ""
    if value[0] not in "\"'":
        return value
    quote = value[0]
    if len(value) < 2 or value[-1] != quote:
        raise ValueError(f"malformed quoted value in {file} at line {line}")
    body = value[1:-1]
    if quote == "'":
        return body
    result: list[str] = []
    escaped = False
    for char in body:
        if escaped:
            result.append(char if char in {'"', "\\"} else "\\" + char)
            escaped = False
        elif char == "\\":
            escaped = True
        else:
            result.append(char)
    if escaped:
        raise ValueError(f"malformed escape sequence in {file} at line {line}")
    return "".join(result)


def read_file(filename: str) -> dict[str, str]:
    path = Path(filename)
    entries: dict[str, str] = {}
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError as error:
        raise ValueError(f"cannot read dotenv file {path}: {error.strerror}") from error
    for number, raw in enumerate(lines, 1):
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        if "=" not in raw:
            raise ValueError(f"malformed dotenv entry in {path} at line {number}")
        key, raw_value = raw.split("=", 1)
        if not KEY.fullmatch(key):
            raise ValueError(f"malformed dotenv key in {path} at line {number}")
        if key in entries:
            raise ValueError(f"duplicate dotenv key {key} in {path}")
        entries[key] = parse_value(raw_value, path, number)
    return entries


def main() -> int:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--file", required=True)
    parser.add_argument("--get", action="append", default=[])
    parser.add_argument("--allow-empty", action="store_true")
    args = parser.parse_args()
    try:
        values = read_file(args.file)
        for key in args.get:
            if key not in values or (not args.allow_empty and not values[key]):
                raise ValueError(f"{key}=missing")
            sys.stdout.write(values[key])
            sys.stdout.write("\n")
    except ValueError as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
