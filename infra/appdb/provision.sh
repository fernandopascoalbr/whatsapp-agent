#!/bin/sh
# Cria o usuário e o banco do backend, a cada início, repetindo até conseguir. Idempotente: nunca
# altera a senha de um usuário existente (a troca é só por rotate.sh). A saída do psql é descartada,
# porque uma falha poderia citar a instrução com a senha.
set -u
unset POSTGRES_PASSWORD

provision() {
  [ -n "${APP_DB_PASSWORD:-}" ] || return 1
  psql --username=appdb_admin --dbname=postgres --no-psqlrc --quiet --set=ON_ERROR_STOP=1 \
    >/dev/null 2>&1 <<'SQL'
\getenv password APP_DB_PASSWORD
SELECT format('CREATE ROLE app_backend LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD %L', :'password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_backend') \gexec
SELECT 'CREATE DATABASE app OWNER app_backend'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'app') \gexec
REVOKE CONNECT, TEMPORARY ON DATABASE app FROM PUBLIC;
ALTER ROLE appdb_admin PASSWORD NULL;
SQL
}

# Por TCP: o servidor temporário da criação do volume escuta somente no soquete.
until pg_isready --quiet --host=127.0.0.1 --username=appdb_admin --dbname=postgres && provision; do
  sleep 2
done
echo 'appdb: provisioned'
