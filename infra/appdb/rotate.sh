#!/bin/sh
# Troca a senha do backend pelo valor atual de APP_DB_PASSWORD deste contêiner (pnpm env:rotate).
set -eu

if [ -n "${APP_DB_PASSWORD:-}" ] &&
  psql --username=appdb_admin --dbname=postgres --no-psqlrc --quiet --set=ON_ERROR_STOP=1 \
    >/dev/null 2>&1 <<'SQL'
\getenv password APP_DB_PASSWORD
ALTER ROLE app_backend PASSWORD :'password';
SQL
then
  echo 'appdb: password rotated'
else
  echo 'appdb: password rotation failed' >&2
  exit 1
fi
