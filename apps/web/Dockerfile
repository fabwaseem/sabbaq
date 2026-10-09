FROM node:22-alpine
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY packages/core packages/core
COPY apps/web apps/web
RUN pnpm --filter @sabbaq/core build && pnpm --filter @sabbaq/web build
WORKDIR /app/apps/web
ENV PORT=3000
EXPOSE 3000
CMD ["pnpm", "start"]
