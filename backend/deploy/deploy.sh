#!/usr/bin/env bash
# Actualiza a API a partir do GitHub (ramo main) e reinicia o serviço.
# Na droplet:  sudo -u ladha -H bash /opt/ladha/api/backend/deploy/deploy.sh
set -euo pipefail

APP_DIR=/opt/ladha/api/backend
BRANCH="${BRANCH:-main}"
cd "$APP_DIR"

echo "==> git pull ($BRANCH)"
git fetch --quiet origin "$BRANCH"
git reset --hard "origin/$BRANCH"

echo "==> npm ci (inclui prisma generate)"
npm ci --no-audit --no-fund

echo "==> build"
npm run build

echo "==> migrations"
npx prisma migrate deploy

if [ "${1:-}" = "--first-run" ]; then
  echo "==> dados de referência (províncias e municípios)"
  npm run db:reference
  exit 0 # o setup-server.sh reinicia o serviço no fim
fi

echo "==> restart"
sudo /usr/bin/systemctl restart ladha-api
sleep 3
sudo /usr/bin/systemctl status ladha-api --no-pager | head -5
