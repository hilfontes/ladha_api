#!/usr/bin/env bash
# Preparação ÚNICA da droplet (Ubuntu 22.04/24.04) para a API LADHA.
# Corre como root:  API_DOMAIN=1-2-3-4.sslip.io bash setup-server.sh
# Idempotente: pode voltar a correr sem perder dados nem segredos.
set -euo pipefail

: "${API_DOMAIN:?Defina API_DOMAIN (ex.: 1-2-3-4.sslip.io ou api.ladha.ao)}"
REPO_URL="${REPO_URL:-https://github.com/hilfontes/ladha_api.git}"
BRANCH="${BRANCH:-main}"
NODE_MAJOR="${NODE_MAJOR:-26}"
APP_USER=ladha
APP_ROOT=/opt/ladha
APP_DIR=$APP_ROOT/api/backend
STORAGE_DIR=/var/lib/ladha/storage
ENV_FILE=$APP_DIR/.env
export DEBIAN_FRONTEND=noninteractive

log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

log "Fuso horário e pacotes base"
timedatectl set-timezone Africa/Luanda || true
apt-get update -y
apt-get install -y ca-certificates curl gnupg git ufw openssl \
  debian-keyring debian-archive-keyring apt-transport-https \
  fonts-liberation fonts-dejavu-core

log "Swap de 2 GB (build e Chrome em droplets pequenas)"
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

log "Firewall: só SSH, HTTP e HTTPS (a porta 4000 fica fechada)"
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

log "Node.js $NODE_MAJOR"
if ! node -v 2>/dev/null | grep -q "^v$NODE_MAJOR\."; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi
node -v

log "PostgreSQL (apenas localhost)"
apt-get install -y postgresql
systemctl enable --now postgresql

log "Caddy (HTTPS automático com Let's Encrypt)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

log "Utilizador e pastas da aplicação"
id -u $APP_USER >/dev/null 2>&1 || useradd --system --create-home --shell /bin/bash $APP_USER
mkdir -p $APP_ROOT $STORAGE_DIR
chown -R $APP_USER:$APP_USER $APP_ROOT /var/lib/ladha
chmod 750 /var/lib/ladha $STORAGE_DIR

log "Código ($REPO_URL, ramo $BRANCH)"
if [ ! -d $APP_ROOT/api/.git ]; then
  sudo -u $APP_USER git clone --branch "$BRANCH" "$REPO_URL" $APP_ROOT/api
fi

log "Base de dados e segredos"
if [ ! -f $ENV_FILE ]; then
  DB_PASSWORD=$(openssl rand -hex 24)
  sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ladha') THEN
    CREATE ROLE ladha LOGIN PASSWORD '$DB_PASSWORD';
  ELSE
    ALTER ROLE ladha PASSWORD '$DB_PASSWORD';
  END IF;
END \$\$;
SQL
  sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='ladha'" | grep -q 1 \
    || sudo -u postgres createdb -O ladha ladha

  API_KEY=$(openssl rand -hex 32)
  cat > $ENV_FILE <<ENV
NODE_ENV=production
PORT=4000
# Origem do frontend na Vercel (actualizar depois do primeiro deploy)
ALLOWED_ORIGINS=http://localhost:3000
ERRORS_BASE_URL=https://ladha.ao/errors
DUES_DUE_DAY=10
DATABASE_URL="postgresql://ladha:$DB_PASSWORD@127.0.0.1:5432/ladha?schema=public"
STORAGE_DIR=$STORAGE_DIR
# URL público do frontend (QR code dos recibos) — actualizar depois do deploy na Vercel
PUBLIC_APP_URL=http://localhost:3000
PAYMENTS_SEGREGATION_OF_DUTIES=false
TICKET_RESERVATION_HOURS=48
TICKETS_AUTO_CONFIRM_FREE=false
RESERVATION_EXPIRY_INTERVAL_MINUTES=5
# Chave exigida pelo Caddy (cabeçalho x-ladha-api-key); a mesma vai para a Vercel (API_KEY)
LADHA_API_KEY=$API_KEY
ENV
  chown $APP_USER:$APP_USER $ENV_FILE
  chmod 600 $ENV_FILE
fi
API_KEY=$(grep '^LADHA_API_KEY=' $ENV_FILE | cut -d= -f2)

log "Serviço systemd"
cat > /etc/systemd/system/ladha-api.service <<UNIT
[Unit]
Description=LADHA API (NestJS)
After=network.target postgresql.service
Requires=postgresql.service

[Service]
Type=simple
User=$APP_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=/usr/bin/node dist/main
Restart=always
RestartSec=5
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable ladha-api

log "Sudo restrito: o utilizador $APP_USER só pode reiniciar o serviço"
cat > /etc/sudoers.d/ladha-api <<SUDO
$APP_USER ALL=(root) NOPASSWD: /usr/bin/systemctl restart ladha-api, /usr/bin/systemctl status ladha-api
SUDO
chmod 440 /etc/sudoers.d/ladha-api

log "Caddy: HTTPS em $API_DOMAIN, /uploads público, resto exige a chave"
cat > /etc/caddy/Caddyfile <<CADDY
$API_DOMAIN {
	encode gzip
	request_body {
		max_size 12MB
	}

	# Cartazes das actividades (públicos, pedidos pelo rewrite /uploads da Vercel)
	handle /uploads/* {
		reverse_proxy 127.0.0.1:4000
	}

	@authorized header X-Ladha-Api-Key "$API_KEY"
	handle @authorized {
		reverse_proxy 127.0.0.1:4000 {
			header_up -X-Ladha-Api-Key
		}
	}

	handle {
		respond "Unauthorized" 401
	}
}
CADDY
chown root:caddy /etc/caddy/Caddyfile
chmod 640 /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl enable caddy
systemctl reload caddy || systemctl restart caddy

log "Primeiro deploy"
sudo -u $APP_USER -H bash $APP_DIR/deploy/deploy.sh --first-run

log "Dependências de sistema do Chrome (PDFs)"
cd $APP_DIR && sudo -u $APP_USER -H npx --yes puppeteer browsers install chrome >/dev/null
CHROME_BIN=$(ls -d /home/$APP_USER/.cache/puppeteer/chrome/*/chrome-linux64/chrome | tail -1)
MISSING=$(ldd "$CHROME_BIN" | awk '/not found/{print $1}' || true)
if [ -n "$MISSING" ]; then
  npx --yes puppeteer browsers install chrome --install-deps >/dev/null
fi
systemctl restart ladha-api

log "Concluído. API em https://$API_DOMAIN/api/v1"
