#!/usr/bin/env bash
set -Eeuo pipefail

uname -a
cat /etc/os-release
nproc
free -h
df -h
df -i
lsblk
timedatectl
sudo docker ps -a
sudo docker images
sudo docker volume ls
sudo docker network ls
sudo ss -lntup
sudo ufw status verbose || true
sudo nft list ruleset || true
sudo iptables -S || true
