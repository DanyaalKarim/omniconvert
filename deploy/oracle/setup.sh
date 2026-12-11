#!/usr/bin/env bash
# OmniConvert worker + Gotenberg on an Oracle Cloud Always Free VM (Ubuntu 24.04, arm64).
# Usage on the VM (as the default "ubuntu" user):
#   bash setup.sh            install Docker, fetch the code, start both containers
#   bash setup.sh update     pull the latest main branch and rebuild
# Needs /opt/omniconvert/deploy/oracle/worker.env (copied from your computer, chmod 600).
set -euo pipefail

REPO=https://github.com/DanyaalKarim/omniconvert.git
DIR=/opt/omniconvert
ENV_FILE=$DIR/deploy/oracle/worker.env

if ! command -v docker >/dev/null 2>&1; then
  echo "==> Installing Docker"
  sudo apt-get update -y
  sudo apt-get install -y ca-certificates curl git
  sudo install -m 0755 -d /etc/apt/keyrings
  sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  sudo chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  sudo systemctl enable --now docker
  sudo usermod -aG docker "$USER"
fi

if [ ! -d "$DIR/.git" ]; then
  echo "==> Fetching OmniConvert"
  sudo mkdir -p "$DIR" && sudo chown "$USER":"$USER" "$DIR"
  git clone --depth 1 "$REPO" "$DIR"
elif [ "${1:-}" = "update" ]; then
  echo "==> Updating OmniConvert"
  git -C "$DIR" fetch --depth 1 origin main
  git -C "$DIR" reset --hard origin/main
fi

if [ ! -f "$ENV_FILE" ]; then
  echo "Missing $ENV_FILE — copy worker.env from your computer first (see DEPLOYMENT.md §A.4)." >&2
  exit 1
fi
chmod 600 "$ENV_FILE"

echo "==> Building and starting (first build takes 5–10 minutes)"
cd "$DIR/deploy/oracle"
sudo docker compose up -d --build
sudo docker image prune -f >/dev/null
sudo docker compose ps
