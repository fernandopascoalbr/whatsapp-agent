# Contexto de build: raiz do repositório. Nenhum ARG ou ENV com segredo: tudo o que entra aqui
# pode chegar ao navegador.
FROM node:24.23.0-alpine3.24 AS base
RUN npm install -g pnpm@12.8.1
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
# As permissões do host não podem impedir o usuário node de ler os manifestos.
RUN chmod 644 package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json apps/web/package.json

FROM base AS dev
RUN pnpm install --frozen-lockfile --filter @whatsapp-agent/web...
# O usuário node precisa escrever em apps/web (cache do Vite e arquivos sincronizados pelo watch).
RUN chown -R node:node /app/apps/web
COPY --chown=node:node apps/web/ apps/web/
USER node
WORKDIR /app/apps/web
CMD ["pnpm", "run", "dev"]

FROM base AS build
RUN pnpm install --frozen-lockfile --filter @whatsapp-agent/web...
COPY apps/web/ apps/web/
RUN pnpm --filter @whatsapp-agent/web run build

FROM nginx:1.30.8-alpine AS runtime
RUN rm -rf /usr/share/nginx/html/*
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY apps/web/nginx.conf.template /etc/nginx/templates/default.conf.template
