# Contexto de build: raiz do repositório. Nenhum ARG ou ENV com segredo: a configuração entra só
# na execução.
FROM node:24.23.0-alpine3.24 AS base
RUN npm install -g pnpm@12.8.1
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/backend/package.json apps/backend/
# As permissões do host não podem impedir o usuário node de ler os manifestos.
RUN chmod 644 package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json apps/backend/package.json

FROM base AS dev
RUN pnpm install --frozen-lockfile --filter @whatsapp-agent/backend...
# O usuário node precisa escrever em apps/backend (dist e arquivos sincronizados pelo watch).
RUN mkdir /data && chown -R node:node /data /app/apps/backend
COPY --chown=node:node apps/backend/ apps/backend/
USER node
WORKDIR /app/apps/backend
CMD ["pnpm", "run", "dev"]

FROM base AS build
RUN pnpm install --frozen-lockfile --filter @whatsapp-agent/backend...
COPY apps/backend/ apps/backend/
RUN chmod 644 apps/backend/package.json && pnpm --filter @whatsapp-agent/backend run build

FROM base AS production-dependencies
RUN pnpm install --frozen-lockfile --prod --filter @whatsapp-agent/backend...

FROM node:24.23.0-alpine3.24 AS runtime
WORKDIR /app/apps/backend
COPY --from=production-dependencies /app/node_modules /app/node_modules
COPY --from=production-dependencies /app/apps/backend/node_modules ./node_modules
COPY --from=build /app/apps/backend/package.json ./
COPY --from=build /app/apps/backend/dist ./dist
RUN mkdir /data && chown node:node /data
USER node
CMD ["node", "dist/main.js"]
