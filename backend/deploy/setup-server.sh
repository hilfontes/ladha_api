#!/usr/bin/env bash
# Preparação ÚNICA da droplet (Ubuntu 22.04/24.04) para a API LADHA.
# Corre como root:  API_DOMAIN=1-2-3-4.sslip.io bash setup-server.sh
#
# Pensado para uma droplet PARTILHADA com outras aplicações: só ACRESCENTA
# (utilizador, base de dados, serviço e site nginx próprios). Não altera o
# Node.js instalado, a firewall, o fuso horário nem os outros sites do nginx.
# Idempotente: pode voltar a correr sem perder dados nem segredos.
set -euo pipefail

: "${API_DOMAIN:?Defina API_DOMAIN (ex.: 1-2-3-4.sslip.io ou api.ladha.ao)}"
REPO_URL="${REPO_URL:-https://github.com/hilfontes/ladha_api.git}"
BRANCH="${BRANCH:-main}"
NODE_MAJOR="${NODE_MAJOR:-24}"   # só usado se não houver Node >= 22
API_PORT="${API_PORT:-4000}"
APP_USER=ladha
APP_ROOT=/opt/ladha
APP_DIR=$APP_ROOT/api/backend
STORAGE_DIR=/var/lib/ladha/storage
ENV_FILE=$APP_DIR/.env
NGINX_SITE=/etc/nginx/sites-available/ladha-api
export DEBIAN_FRONTEND=noninteractive

log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

if ss -tln | grep -q ":$API_PORT " && ! systemctl is-active --quiet ladha-api; then
  echo "A porta $API_PORT já está ocupada por outra aplicação. Use API_PORT=..." >&2
  exit 1
fi

log "Pacotes base e bibliotecas do Chrome (sem reiniciar outros serviços)"
export NEEDRESTART_MODE=l
apt-get update -y
apt-get install -y ca-certificates curl gnupg git openssl unzip nginx certbot \
  python3-certbot-nginx fonts-liberation fonts-dejavu-core
# Nomes do Ubuntu 24.04 (t64); no 22.04 retire o sufixo t64.
apt-get install -y libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libasound2t64 \
  libgbm1 libcairo2 libpango-1.0-0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
  libatspi2.0-0t64 libnss3 libxkbcommon0 libdrm2 libxshmfence1 libx11-xcb1

log "Swap de 2 GB (build e Chrome em droplets pequenas)"
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

log "Node.js"
if ! node -v 2>/dev/null | grep -qE '^v(2[2-9]|[3-9][0-9])\.'; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi
node -v

log "Firewall (só acrescenta HTTP/HTTPS se o ufw estiver activo)"
if ufw status 2>/dev/null | grep -q 'Status: active'; then
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
else
  echo "AVISO: ufw inactivo — a porta $API_PORT fica acessível directamente." >&2
fi

log "PostgreSQL"
command -v psql >/dev/null || apt-get install -y postgresql
systemctl enable --now postgresql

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
  MEMBER_SECRET=$(openssl rand -hex 32)
  ADMIN_SECRET=$(openssl rand -hex 32)
  cat > $ENV_FILE <<ENV
NODE_ENV=production
PORT=$API_PORT
TZ=Africa/Luanda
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
# Chave exigida pelo nginx (cabeçalho x-ladha-api-key); a mesma vai para a Vercel (API_KEY)
LADHA_API_KEY=$API_KEY
# UC-04 — segredo dos tokens de sessão do associado (só a API o conhece)
MEMBER_SESSION_SECRET=$MEMBER_SECRET
# UC-A01 — segredo das sessões dos administradores e da cifra do 2FA (mudá-lo obriga a refazer o 2FA)
ADMIN_SESSION_SECRET=$ADMIN_SECRET
ENV
  chown $APP_USER:$APP_USER $ENV_FILE
  chmod 600 $ENV_FILE
fi
API_KEY=$(grep '^LADHA_API_KEY=' $ENV_FILE | cut -d= -f2)
# Instalações anteriores ao UC-04: acrescenta o segredo em falta.
grep -q '^MEMBER_SESSION_SECRET=' $ENV_FILE || echo "MEMBER_SESSION_SECRET=$(openssl rand -hex 32)" >> $ENV_FILE
grep -q '^ADMIN_SESSION_SECRET=' $ENV_FILE || echo "ADMIN_SESSION_SECRET=$(openssl rand -hex 32)" >> $ENV_FILE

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
visudo -cf /etc/sudoers.d/ladha-api

log "Primeiro deploy (build, migrations, dados de referência)"
sudo -u $APP_USER -H bash $APP_DIR/deploy/deploy.sh --first-run

log "Chrome para os PDFs"
cd $APP_DIR
CHROME_GLOB="/home/$APP_USER/.cache/puppeteer/chrome/*/chrome-linux64/chrome"
# Remove instalações incompletas (pasta criada mas sem executável).
for d in /home/$APP_USER/.cache/puppeteer/chrome/*/; do
  [ -d "$d" ] && [ ! -x "$d/chrome-linux64/chrome" ] && rm -rf "$d"
done
sudo -u $APP_USER -H npx puppeteer browsers install chrome
if ldd $CHROME_GLOB | grep -q 'not found'; then
  echo "Faltam bibliotecas do Chrome:" >&2; ldd $CHROME_GLOB | grep 'not found' >&2; exit 1
fi
systemctl restart ladha-api

log "nginx: site próprio para $API_DOMAIN"
LOCATIONS=$(cat <<LOC
    client_max_body_size 12m;

    # Cartazes das actividades (públicos, pedidos pelo rewrite /uploads da Vercel)
    location /uploads/ {
        proxy_pass http://127.0.0.1:$API_PORT;
        proxy_set_header Host \$host;
    }

    # Resto da API: só com a chave partilhada com a Vercel
    location / {
        if (\$http_x_ladha_api_key != "$API_KEY") { return 401; }
        proxy_set_header X-Ladha-Api-Key "";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 90s;
        proxy_pass http://127.0.0.1:$API_PORT;
    }
LOC
)
CERT=/etc/letsencrypt/live/$API_DOMAIN/fullchain.pem
if [ ! -f "$CERT" ]; then
  # Primeiro só HTTP, para o certbot validar o domínio.
  cat > $NGINX_SITE <<NGX
server {
    listen 80;
    listen [::]:80;
    server_name $API_DOMAIN;
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 404; }
}
NGX
  ln -sf $NGINX_SITE /etc/nginx/sites-enabled/ladha-api
  nginx -t && systemctl reload nginx
  certbot certonly --webroot -w /var/www/html -d "$API_DOMAIN" \
    --non-interactive --agree-tos --register-unsafely-without-email \
    --deploy-hook "systemctl reload nginx"
fi
cat > $NGINX_SITE <<NGX
server {
    listen 80;
    listen [::]:80;
    server_name $API_DOMAIN;
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 301 https://\$host\$request_uri; }
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name $API_DOMAIN;
    ssl_certificate $CERT;
    ssl_certificate_key /etc/letsencrypt/live/$API_DOMAIN/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

$LOCATIONS
}
NGX
chmod 640 $NGINX_SITE
ln -sf $NGINX_SITE /etc/nginx/sites-enabled/ladha-api
nginx -t && systemctl reload nginx

log "Concluído. API em https://$API_DOMAIN/api/v1"
echo "Primeiro Super Admin: sudo -u $APP_USER -H bash -c 'cd $APP_DIR && npm run admin:bootstrap -- --name "Nome" --email email@exemplo'"
