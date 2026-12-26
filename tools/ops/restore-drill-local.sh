#!/usr/bin/env bash
# Local point-in-time restore drill (SEC-3, docs/runbooks/backup-restore.md section 4).
#
# Proves, on a throwaway PostgreSQL 18 container and nothing else, the same idea Neon's restore uses: a base backup plus a
# log of every change lets you open the database as it was at one moment, here the moment before a "bad" change.
# Touches no cloud account, no Neon project, no existing Docker object: every container and volume is named
# promarket-drill-<random> and removed at the end.
#
# Usage: bash tools/ops/restore-drill-local.sh        (Docker must be running)
set -euo pipefail
# Git Bash on Windows would rewrite /base and /wal inside the docker commands into Windows paths.
export MSYS_NO_PATHCONV=1

IMAGE="postgres:18-alpine"
RUN="promarket-drill-$RANDOM$RANDOM"
PRIMARY="$RUN-primary"
RESTORED="$RUN-restored"
VOL_DATA="$RUN-data"
VOL_WAL="$RUN-wal"
VOL_BASE="$RUN-base"
VOL_RESTORED="$RUN-restored-data"

cleanup() {
  docker rm -f "$PRIMARY" "$RESTORED" >/dev/null 2>&1 || true
  docker volume rm "$VOL_DATA" "$VOL_WAL" "$VOL_BASE" "$VOL_RESTORED" >/dev/null 2>&1 || true
}
trap cleanup EXIT

psql_in() { docker exec -u postgres "$1" psql -X -A -t -v ON_ERROR_STOP=1 -d promarket "${@:2}"; }

wait_ready() {
  for _ in $(seq 1 60); do
    if docker exec -u postgres "$1" pg_isready -q -d postgres >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "FAIL: $1 did not become ready" >&2
  return 1
}

echo "1. Start a primary with continuous WAL archiving (the stand-in for Neon's change history)"
for v in "$VOL_DATA" "$VOL_WAL" "$VOL_BASE" "$VOL_RESTORED"; do docker volume create "$v" >/dev/null; done
docker run -d --name "$PRIMARY" -e POSTGRES_PASSWORD=drill -e POSTGRES_DB=promarket \
  -v "$VOL_DATA:/var/lib/postgresql" -v "$VOL_WAL:/wal" -v "$VOL_BASE:/base" "$IMAGE" \
  -c wal_level=replica -c archive_mode=on \
  -c "archive_command=test ! -f /wal/%f && cp %p /wal/%f" -c archive_timeout=5 >/dev/null
docker exec -u root "$PRIMARY" sh -c 'chown postgres:postgres /wal /base'
wait_ready "$PRIMARY"
# The image restarts once after initialising; wait for the second start.
sleep 3
wait_ready "$PRIMARY"

echo "2. Create customer-like data (fictional rows) and take a base backup"
psql_in "$PRIMARY" -c "CREATE TABLE inquiries (id serial PRIMARY KEY, business text NOT NULL, created_at timestamptz DEFAULT now());
  INSERT INTO inquiries (business) SELECT 'business-' || g FROM generate_series(1, 100) g;"
docker exec -u postgres "$PRIMARY" pg_basebackup -D /base/backup -Ft -z -X none -c fast -U postgres
echo "   rows at backup time: $(psql_in "$PRIMARY" -c 'SELECT count(*) FROM inquiries')"

echo "3. More good changes, then note the moment we want to come back to"
psql_in "$PRIMARY" -c "INSERT INTO inquiries (business) SELECT 'late-' || g FROM generate_series(1, 25) g;"
sleep 2
TARGET="$(psql_in "$PRIMARY" -c "SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') || '+00'")"
GOOD_COUNT="$(psql_in "$PRIMARY" -c 'SELECT count(*) FROM inquiries')"
echo "   restore target: $TARGET   (rows then: $GOOD_COUNT)"
sleep 2

echo "4. The disaster: someone deletes everything, then the log is flushed to the archive"
psql_in "$PRIMARY" -c "DELETE FROM inquiries;"
psql_in "$PRIMARY" -c "SELECT pg_switch_wal();" >/dev/null
sleep 8
echo "   rows after the disaster: $(psql_in "$PRIMARY" -c 'SELECT count(*) FROM inquiries')"

echo "5. Restore the base backup into a NEW container and replay the log up to the target (the primary is left as it is)"
docker run --rm --name "$RESTORED-prep" -u root -v "$VOL_RESTORED:/var/lib/postgresql" -v "$VOL_BASE:/base:ro" -v "$VOL_WAL:/wal:ro" --entrypoint sh "$IMAGE" -c "
  set -e
  d=/var/lib/postgresql/restore
  mkdir -p \$d && tar -xzf /base/backup/base.tar.gz -C \$d
  # The backup was taken with -X none: the log needed to make it consistent comes from the archive.
  touch \$d/recovery.signal
  {
    echo \"restore_command = 'cp /wal/%f %p'\"
    echo \"recovery_target_time = '$TARGET'\"
    echo \"recovery_target_action = 'promote'\"
  } >> \$d/postgresql.auto.conf
  chown -R postgres:postgres /var/lib/postgresql
  chmod 700 \$d
"
docker run -d --name "$RESTORED" -e POSTGRES_PASSWORD=drill -v "$VOL_RESTORED:/var/lib/postgresql" -v "$VOL_WAL:/wal:ro" "$IMAGE" \
  postgres -D /var/lib/postgresql/restore >/dev/null
wait_ready "$RESTORED"
for _ in $(seq 1 60); do
  if [ "$(docker exec -u postgres "$RESTORED" psql -X -A -t -d postgres -c 'SELECT pg_is_in_recovery()')" = "f" ]; then break; fi
  sleep 1
done

RESTORED_COUNT="$(docker exec -u postgres "$RESTORED" psql -X -A -t -d promarket -c 'SELECT count(*) FROM inquiries')"
echo "6. Result: restored rows = $RESTORED_COUNT, expected = $GOOD_COUNT"
if [ "$RESTORED_COUNT" = "$GOOD_COUNT" ] && [ "$GOOD_COUNT" != "0" ]; then
  echo "PASS: the database was opened as it was just before the deletion."
else
  echo "FAIL: the restored data does not match." >&2
  exit 1
fi
