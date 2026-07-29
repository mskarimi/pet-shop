#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"
export IMAGE_TAG="${1:-${IMAGE_TAG:-latest}}"
compose build backend storefront cms
