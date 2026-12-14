#!/usr/bin/env bash
set -euo pipefail

origin="http://localhost:${BOOKING_HTTP_PORT:-8080}"
api="$origin/api/v1"
tmp_dir="$(mktemp -d)"
trap 'rm -f -- "$tmp_dir/index.html" "$tmp_dir/nested.html" "$tmp_dir/photo.png" "$tmp_dir/before" "$tmp_dir/after"; rmdir -- "$tmp_dir"' EXIT

docker compose up -d --wait --wait-timeout 120
curl -fsS "$api/ready" | jq -e '.status == "ok"'
curl -fsS "$origin/" -o "$tmp_dir/index.html"
curl -fsS "$origin/bookings/test/edit" -o "$tmp_dir/nested.html"
cmp "$tmp_dir/index.html" "$tmp_dir/nested.html"

printf '%s\n' 'Smoke-123' 'Smoke-123' |
  docker compose exec -T backend python -m scripts.create_admin --login smoke --name Smoke
token="$(curl -fsS "$api/auth/login" --json '{"login":"smoke","password":"Smoke-123"}' |
  jq -er '.token')"
auth=(-H "Authorization: Bearer $token")
building_id="$(
  docker compose exec -T postgres sh -c 'exec psql -v ON_ERROR_STOP=1 -Atq -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
INSERT INTO building (id, name) VALUES (gen_random_uuid(), 'Compose smoke') RETURNING id;
SQL
)"
room_id="$(curl -fsS "$api/rooms" "${auth[@]}" \
  --json "$(jq -cn --arg id "$building_id" '{number:"SMOKE", building_id:$id}')" | jq -er '.id')"

docker compose exec -T backend python -c \
  'from PIL import Image; import sys; Image.new("RGB", (32, 32)).save(sys.stdout.buffer, "PNG")' \
  > "$tmp_dir/photo.png"
photo_url="$(curl -fsS -X PUT "$api/rooms/$room_id/photo" "${auth[@]}" \
  -F "file=@$tmp_dir/photo.png" | jq -er '.photo_url')"
[[ "$photo_url" == "$origin/public/"* ]]
curl -fsS "$photo_url" -o "$tmp_dir/before"
test -s "$tmp_dir/before"

docker compose down
docker compose up -d --wait --wait-timeout 120
curl -fsS "$api/rooms/$room_id" "${auth[@]}" | jq -e --arg url "$photo_url" '.photo_url == $url'
curl -fsS "$photo_url" -o "$tmp_dir/after"
cmp "$tmp_dir/before" "$tmp_dir/after"
bash scripts/check_my_bookings.sh "$api" "$room_id" "$token"
