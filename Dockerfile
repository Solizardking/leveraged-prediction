# Leveraged Prediction web frontend (Next.js) — Fly.io image.
# Replaces the Vercel deployment of the same app: build is
# `pnpm install --frozen-lockfile && pnpm build`, start is `next start`.
# NEXT_PUBLIC_* values are build-time inlined by Next.js, so they arrive
# as build args (see fly.toml [build.args]); server-only secrets are Fly
# secrets and are never baked into the image.
FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.33.2 --activate

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ARG NEXT_PUBLIC_SOLANA_RPC_ENDPOINT
ARG NEXT_PUBLIC_ROUTER_ENDPOINT
ARG NEXT_PUBLIC_LEVERAGED_PREDICTION_PROGRAM_ID
ARG NEXT_PUBLIC_LEVERAGED_PREDICTION_MARKET_ID
ARG NEXT_PUBLIC_SESSION_SETUP_LOOKUP_TABLE
ARG NEXT_PUBLIC_INDEXER_API_URL
ENV NEXT_PUBLIC_SOLANA_RPC_ENDPOINT=$NEXT_PUBLIC_SOLANA_RPC_ENDPOINT \
    NEXT_PUBLIC_ROUTER_ENDPOINT=$NEXT_PUBLIC_ROUTER_ENDPOINT \
    NEXT_PUBLIC_LEVERAGED_PREDICTION_PROGRAM_ID=$NEXT_PUBLIC_LEVERAGED_PREDICTION_PROGRAM_ID \
    NEXT_PUBLIC_LEVERAGED_PREDICTION_MARKET_ID=$NEXT_PUBLIC_LEVERAGED_PREDICTION_MARKET_ID \
    NEXT_PUBLIC_SESSION_SETUP_LOOKUP_TABLE=$NEXT_PUBLIC_SESSION_SETUP_LOOKUP_TABLE \
    NEXT_PUBLIC_INDEXER_API_URL=$NEXT_PUBLIC_INDEXER_API_URL \
    NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

FROM base AS runner
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.ts ./next.config.ts
EXPOSE 8080
CMD ["sh", "-c", "./node_modules/.bin/next start -p ${PORT:-8080}"]
