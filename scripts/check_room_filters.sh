#!/usr/bin/env bash
# Exercise the room catalogue against the disposable Compose smoke database.
set -euo pipefail
api="http://localhost:${BOOKING_HTTP_PORT:-8080}/api/v1"
login() {
  curl -fsS "$api/auth/login" --json "$(jq -cn --arg login "$1" '{login:$login,password:"Smoke-123"}')" | jq -er .token
}
admin="$(login smoke)"
curl -fsS "$api/users" -H "Authorization: Bearer $admin" \
  --json '{"login":"catalogue","name":"Reader","password":"Smoke-123","confirm_password":"Smoke-123"}' >/dev/null
reader="$(login catalogue)"

fixture="$(docker compose exec -T postgres sh -c 'exec psql -v ON_ERROR_STOP=1 -Atq -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
BEGIN;
INSERT INTO building VALUES (gen_random_uuid(),'Filter building') RETURNING id AS building \gset
INSERT INTO equipment VALUES (gen_random_uuid(),'Filter board') RETURNING id AS board \gset
INSERT INTO equipment VALUES (gen_random_uuid(),'Filter screen') RETURNING id AS screen \gset
INSERT INTO teaching_period_template VALUES (gen_random_uuid(), 88, '06:00', '07:00') RETURNING id AS period \gset
INSERT INTO room (id, created_at, updated_at, building_id, number, capacity, floor, status)
SELECT gen_random_uuid(), now(), now(), :'building', n, c, 1, s
FROM (VALUES ('Ф%1', 30, 'published'), ('Ф%2', 30, 'published'), ('Ф%3', 10, 'published'), ('Фx4', NULL, 'draft')) AS r(n,c,s);
INSERT INTO room_equipment SELECT id, :'board' FROM room WHERE building_id=:'building';
INSERT INTO room_equipment SELECT id, :'screen' FROM room WHERE building_id=:'building' AND number='Ф%2';
INSERT INTO scheduled_lesson(id,created_at,updated_at,room_id,period_id,date,subject)
SELECT gen_random_uuid(),now(),now(),id,:'period',current_date+8,'Filter lesson' FROM room WHERE number='Ф%1';
INSERT INTO booking(id,created_at,updated_at,room_id,period_id,date,title,participants,owner_id,status)
SELECT gen_random_uuid(),now(),now(),id,:'period',current_date+8,'Filter booking',1,
       (SELECT id FROM "user" WHERE login='smoke'), CASE WHEN number='Ф%2' THEN 'active' ELSE 'cancelled' END
FROM room WHERE number IN ('Ф%2','Ф%3');
COMMIT;
SELECT json_build_object('building', :'building', 'board', :'board', 'screen', :'screen', 'period', :'period', 'date', current_date+8);
SQL
)"
building="$(jq -er .building <<< "$fixture")"
rooms() {
  local token=$1
  shift
  curl -fsSG "$api/rooms" -H "Authorization: Bearer $token" -d "building_id=$building" "$@"
}
rooms "$admin" --data-urlencode 'q= ф% ' | jq -e '.total == 3'
rooms "$admin" -d 'sort_by=capacity&sort_order=desc' | jq -e '[.items[].number] == ["Ф%1","Ф%2","Ф%3","Фx4"]'
rooms "$reader" -d 'sort_by=capacity&sort_order=asc&page=1&page_size=1' | jq -e '.total == 3 and .items[0].number == "Ф%3"'
rooms "$reader" -d 'min_capacity=30&page=3&page_size=1' | jq -e '.items == [] and .total == 2'
rooms "$reader" -d "equipment_ids=$(jq -r .board <<< "$fixture")&equipment_ids=$(jq -r .screen <<< "$fixture")" | jq -e '[.items[].number] == ["Ф%2"]'
rooms "$admin" -d 'status=draft' | jq -e '[.items[].number] == ["Фx4"]'
status="$(curl -sS -o /dev/null -w '%{http_code}' "$api/rooms?status=draft" -H "Authorization: Bearer $reader")"
[[ "$status" == 403 ]]
period="$(jq -er .period <<< "$fixture")"
rooms "$admin" -d "date=$(jq -r .date <<< "$fixture")&period_id=$period" | jq -e '[.items[].number] == ["Ф%3"]'
rooms "$reader" -d "date=2000-01-01&period_id=$period" | jq -e '.total == 0'
for invalid in "period_id=$period" 'date=2099-01-01&period_id=00000000-0000-0000-0000-000000000000'; do
  status="$(curl -sS -o /dev/null -w '%{http_code}' "$api/rooms?$invalid" -H "Authorization: Bearer $reader")"
  [[ "$status" == 400 ]]
done
