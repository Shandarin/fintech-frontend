#!/usr/bin/env bash
set -euo pipefail
umask 077

image=$1
name=financetech-dev-caddy
state="$HOME/.$name"
site=/var/www/financetech-dev
install -d -m 0700 "$state"

if [ "$(id -u)" -eq 0 ]; then
  install -d -m 0755 "$site" "$site/releases"
else
  sudo -n install -d -m 0755 -o "$(id -un)" "$site" "$site/releases"
fi

caddyfile="$(cd -- "$(dirname -- "$0")" && pwd)/Caddyfile.dev"
docker run --rm --pull never --network none \
  --mount "type=bind,source=$caddyfile,target=/etc/caddy/Caddyfile,readonly" \
  "$image" caddy validate --config /etc/caddy/Caddyfile
rm -f -- "$state/ready"
install -m 0600 "$caddyfile" "$state/Caddyfile"

if ! docker container inspect "$name" >/dev/null 2>&1; then
  docker run -d --pull never --name "$name" --restart unless-stopped \
    --publish 80:80 --publish 443:443 \
    --mount "type=bind,source=$state/Caddyfile,target=/etc/caddy/Caddyfile,readonly" \
    --mount "type=bind,source=$site,target=$site,readonly" \
    --volume "$name-data:/data" --volume "$name-config:/config" \
    "$image" >/dev/null
else
  docker restart "$name" >/dev/null
fi

for attempt in {1..15}; do
  if curl --noproxy '*' --silent --max-time 2 --output /dev/null --write-out '%{http_code}' \
      --header 'Host: 47.117.137.211' http://127.0.0.1/ | grep -qx 308; then
    test "$(docker container inspect --format '{{.State.Running}}' "$name")" = true
    touch "$state/ready"
    printf 'Caddy is serving the static frontend.\n'
    exit 0
  fi
  sleep 1
done

docker logs --tail 30 "$name" >&2
exit 1
