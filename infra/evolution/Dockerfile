# Evolution API fixada por tag e digest, com a saída passando pelo filtro de falha fechada
# (research R4). Atualizar a imagem exige repetir research R3, R4 e R8.
FROM evoapicloud/evolution-api:v2.3.8@sha256:b2712c06caf333c7a7ade3bbbdd25f70c32abb74537ec75f786c24c99675deb3

COPY infra/evolution/log-guard.mjs infra/evolution/healthcheck.mjs /guard/

# Sem CMD: definir o ENTRYPOINT descarta o CMD herdado, e o filtro conhece o comando original.
ENTRYPOINT ["node","/guard/log-guard.mjs"]
