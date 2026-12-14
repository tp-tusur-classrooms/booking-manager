#!/usr/bin/env bash
# Run against the disposable Compose smoke database.
set -euo pipefail
api=$1
room=$2
admin=(-H "Authorization: Bearer $3")
curl -fsS -X PATCH "$api/rooms/$room" "${admin[@]}" --json '{"floor":1,"capacity":8}' >/dev/null
curl -fsS -X POST "$api/rooms/$room/publish" "${admin[@]}" >/dev/null
period="$(docker compose exec -T postgres sh -c 'exec psql -v ON_ERROR_STOP=1 -Atq -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
INSERT INTO teaching_period_template (id, "order", start_time, end_time)
VALUES (gen_random_uuid(), 99, '20:00', '21:00') RETURNING id;
SQL
)"
curl -fsS "$api/users" "${admin[@]}" --json '{"name":"Owner","login":"owner","password":"Owner-123","confirm_password":"Owner-123"}' >/dev/null
owner_token="$(curl -fsS "$api/auth/login" --json '{"login":"owner","password":"Owner-123"}' | jq -er .token)"
owner=(-H "Authorization: Bearer $owner_token")
bookings="$api/bookings"
data="$(jq -cn --arg room "$room" --arg period "$period" --arg date "$(date -u -d '+7 days' +%F)" \
  '{room_id:$room,period_id:$period,date:$date,title:"Meeting",participants:2}')"
id="$(curl -fsS "$bookings" "${owner[@]}" --json "$data" | jq -er .id)"
url="$bookings/$id"
curl -fsS -X PUT "$url" "${owner[@]}" --json "$data" | jq -e --arg id "$id" '.id == $id'
curl -fsS "$bookings?section=upcoming" "${owner[@]}" | jq -e --arg id "$id" '.total == 1 and .items[0].id == $id'
curl -fsS "$bookings" "${admin[@]}" | jq -e '.total == 0'
check_status() {
  local expected=$1
  shift
  [[ "$(curl -sS -o /dev/null -w '%{http_code}' "$@")" == "$expected" ]]
}
check_status 404 "$url" "${admin[@]}"
check_status 404 -X PUT "$url" "${admin[@]}" --json "$data"
check_status 404 -X POST "$url/cancel" "${admin[@]}"
check_status 400 -X PUT "$url" "${owner[@]}" --json "$(jq '.participants=9' <<< "$data")"
check_status 400 -X PUT "$url" "${owner[@]}" --json "$(jq '.date="2000-01-01"' <<< "$data")"

later="$(jq --arg day "$(date -u -d '+8 days' +%F)" '.date=$day' <<< "$data")"
curl -fsS "$bookings" "${admin[@]}" --json "$later" >/dev/null
check_status 409 -X PUT "$url" "${owner[@]}" --json "$later"
curl -fsS "$url" "${owner[@]}" | jq -e --argjson old "$data" '.date == $old.date and .participants == $old.participants'
free="$(jq --arg day "$(date -u -d '+9 days' +%F)" '.date=$day' <<< "$data")"
curl -fsS -X PUT "$url" "${owner[@]}" --json "$free" | jq -e --argjson new "$free" '.date == $new.date'
check_status 204 -X POST "$url/cancel" "${owner[@]}"
check_status 204 -X POST "$url/cancel" "${owner[@]}"
check_status 409 -X PUT "$url" "${owner[@]}" --json "$free"
curl -fsS "$bookings?section=cancelled" "${owner[@]}" | jq -e --arg id "$id" '.items[0].id == $id'
check_status 201 "$bookings" "${admin[@]}" --json "$free"
