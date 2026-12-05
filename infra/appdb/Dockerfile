# Armazenamento da aplicação: a mesma imagem do PostgreSQL, que cria sozinha o usuário e o banco do
# backend (docs/architecture.md). Contexto de build: raiz do repositório. Sem ARG ou ENV com segredo.
FROM postgres:17.12-alpine3.24

COPY infra/appdb/start.sh infra/appdb/provision.sh infra/appdb/provisioned.sh infra/appdb/rotate.sh /appdb/
# As permissões do host não podem impedir a leitura nem a execução.
RUN chmod 755 /appdb /appdb/*.sh

ENTRYPOINT ["/appdb/start.sh"]
# Definir o ENTRYPOINT descarta o CMD herdado.
CMD ["postgres"]
