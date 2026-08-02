#!/usr/bin/env bash
set -Eeuo pipefail

command -v docker >/dev/null
docker --version
docker compose version
containerd --version
runc --version
docker buildx version
sudo systemctl is-enabled docker
sudo systemctl is-active docker
docker info >/dev/null
docker buildx ls
