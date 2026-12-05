#!/bin/sh
# Entrada do contêiner: dispara o provisionamento em segundo plano e entrega o processo ao PostgreSQL.
set -eu

# Senha descartável do superusuário na criação do volume; o provisionamento a anula em seguida, e ele
# passa a ser utilizável somente pelo soquete local, dentro deste contêiner.
POSTGRES_PASSWORD="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
export POSTGRES_PASSWORD

# Em subshell: o processo passa ao init do contêiner e não vira filho do PostgreSQL.
( /appdb/provision.sh & )

exec docker-entrypoint.sh "$@"
