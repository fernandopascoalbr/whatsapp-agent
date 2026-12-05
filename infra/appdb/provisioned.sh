#!/bin/sh
# Verificação de saúde: o servidor aceita TCP e o usuário e o banco do backend existem.
set -eu

pg_isready --quiet --host=127.0.0.1 --username=appdb_admin --dbname=postgres

owned="$(psql --username=appdb_admin --dbname=postgres --no-psqlrc --tuples-only --no-align \
  --command="SELECT 1 FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba WHERE d.datname = 'app' AND r.rolname = 'app_backend'" \
  2>/dev/null)"
[ "$owned" = '1' ]
