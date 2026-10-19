FROM node:24-alpine
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY packages/core packages/core
COPY apps/web apps/web
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY NEXT_PUBLIC_TERMS_URL NEXT_PUBLIC_DPA_URL
ENV NEXT_PUBLIC_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_TURNSTILE_SITE_KEY \
    NEXT_PUBLIC_TERMS_URL=$NEXT_PUBLIC_TERMS_URL \
    NEXT_PUBLIC_DPA_URL=$NEXT_PUBLIC_DPA_URL
RUN pnpm --filter @sabbaq/core build && pnpm --filter @sabbaq/web build
WORKDIR /app/apps/web
ENV PORT=3000 NEXT_MANUAL_SIG_HANDLE=true
EXPOSE 3000
CMD ["node", "scripts/server-entry.cjs"]
