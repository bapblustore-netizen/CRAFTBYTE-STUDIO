#!/usr/bin/env bash
set -euo pipefail

domain=studio.craftbyte.asia
app=/opt/craftbyte-studio
auth=/etc/nginx/craftbyte-studio.htpasswd
site=/etc/nginx/conf.d/studio.craftbyte.asia.conf
challenges=/var/www/craftbyte-studio-acme
port=18086
service=craftbyte-studio.service

case ${1:-install} in
install)
    test ! -e "$app"
    test ! -e "$site"
    test ! -e "/etc/systemd/system/$service"
    test -z "$(ss -ltn "sport = :$port" | tail -n +2)"
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-upgrade --no-install-recommends \
        ca-certificates git python3-venv ffmpeg fonts-dejavu-core apache2-utils
    git clone --branch game-workflow https://github.com/bapblustore-netizen/CRAFTBYTE-STUDIO "$app"
    git -C "$app" checkout --detach 0f7704c8091b21d6a727307a57cacf2c35c2d43b
    cd "$app"
    python3 - <<'PY'
from pathlib import Path
origin = "https://studio.craftbyte.asia"
path = Path("server.py")
source = path.read_text()
old = "if host not in {'127.0.0.1', 'localhost', 'testserver', '[::1]', '::1'}:"
new = f"if host not in {{'127.0.0.1', 'localhost', 'testserver', '[::1]', '::1'}} and str(request.base_url).rstrip('/') != {origin!r}:"
assert source.count(old) == 1
path.write_text(source.replace(old, new))
path = Path("dist/app.js")
source = path.read_text()
old = "&&!window.CRAFTBYTE_LOCAL"
assert source.count(old) == 1
path.write_text(source.replace(old, f"{old}&&location.origin!=={origin!r}"))
PY
    python3 build.py
    python3 -m venv .venv
    .venv/bin/python -m pip install -r requirements-voice.txt
    cat > "/etc/systemd/system/$service" <<UNIT
[Unit]
Description=Craftbyte Studio
After=network-online.target
Wants=network-online.target
[Service]
DynamicUser=yes
StateDirectory=craftbyte-studio
Environment=CRAFTBYTE_DATA_DIR=/var/lib/craftbyte-studio
EnvironmentFile=-/etc/craftbyte-studio.env
WorkingDirectory=$app
ExecStart=$app/.venv/bin/python -m uvicorn server:app --host 127.0.0.1 --port $port --forwarded-allow-ips 127.0.0.1
Restart=on-failure
[Install]
WantedBy=multi-user.target
UNIT
    systemctl daemon-reload
    systemctl enable --now "$service"
    curl --retry 12 --retry-connrefused --retry-delay 1 -fsS "http://127.0.0.1:$port/api/health" | python3 -c 'import sys,json; d=json.load(sys.stdin); assert d["app"]=="craftbyte-studio" and d["ffmpeg"]; print("STUDIO AND FFMPEG READY")'
    install -d -m 0755 "$challenges"
    cat > "$site" <<NGINX
server {
    listen 80;
    server_name $domain;
    location ^~ /.well-known/acme-challenge/ { root $challenges; }
    location / { return 308 https://$domain\$request_uri; }
}
NGINX
    nginx -t
    systemctl reload nginx
    echo 'NEXT: Set the Studio password using htpasswd.'
    ;;
password)
    if [ -e "$auth" ]; then
        echo 'Password file already exists. Refusing to replace it.'
        exit 1
    fi
    umask 027
    htpasswd -cB "$auth" studio
    chown root:www-data "$auth"
    chmod 0640 "$auth"
    ;;
finish)
    test -s "$auth"
    getent ahostsv4 "$domain" | awk '{print $1}' | grep -qx 103.226.250.21
    certbot certonly --webroot -w "$challenges" -d "$domain" --non-interactive
    grep -q 'listen 443' "$site" || cat >> "$site" <<NGINX

server {
    listen 443 ssl;
    server_name $domain;
    ssl_certificate /etc/letsencrypt/live/$domain/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$domain/privkey.pem;
    auth_basic "Craftbyte Studio";
    auth_basic_user_file $auth;
    client_max_body_size 105m;
    proxy_read_timeout 180s;
    location / {
        proxy_pass http://127.0.0.1:$port;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Authorization "";
    }
}
NGINX
    nginx -t
    systemctl reload nginx
    test "$(curl -sS --resolve "$domain:443:127.0.0.1" -o /dev/null -w '%{http_code}' "https://$domain/api/health")" = 401
    curl -fsS -o /dev/null https://crm.craftbyte.asia/ || true
    echo 'HTTPS READY: Studio requires authentication.'
    ;;
*) exit 2 ;;
esac
