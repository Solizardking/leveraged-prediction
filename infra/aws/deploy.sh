#!/usr/bin/env bash
# Deploy leveraged-prediction (devnet) to AWS Lightsail:
#   lp-db       Lightsail managed PostgreSQL 16 (micro_2_0, private, ~$15/mo)
#   lp-indexer  container service (nano, ~$7/mo): `api` (public :8080) + `writer` (migrate, then run)
#   lp-web      container service (micro, ~$10/mo): Next.js `next start` on :8080
# Idempotent: re-running reuses existing resources and pushes a new deployment.
# Needs: aws CLI v2, docker + lightsailctl plugin, jq, curl. IAM: infra/aws/iam-policy.json.
# Secrets never touch the repo: the DB password is generated and held by Lightsail; the optional
# devnet faucet keypair is read from DEVNET_FAUCET_AUTHORITY_BASE64 in your shell.
set -euo pipefail

REGION="${AWS_REGION:-us-east-2}"
DB="${LP_DB_NAME:-lp-db}"
IDX="${LP_INDEXER_SERVICE:-lp-indexer}"
WEB="${LP_WEB_SERVICE:-lp-web}"
TAGS=(key=Project,value=leveraged-prediction)
PROGRAM_ID="${LEVERAGED_PREDICTION_PROGRAM_ID:-LnZGGLELewDTyeGU2QiyrB7sZ3VJ4P9QpMQW85NAqhz}"
MARKET_ID="${LEVERAGED_PREDICTION_MARKET_ID:-1}"
COLLATERAL_MINT="${LEVERAGED_PREDICTION_COLLATERAL_MINT:-3cCynWiRDy4KJEowaEQC658RGd9oQnFXdCsPuWrpQ14b}"
LOOKUP_TABLE="${NEXT_PUBLIC_SESSION_SETUP_LOOKUP_TABLE:-GesjB2CDFrCWzu1AiYir46ofWwjFAEsrjQiMqh8tcZWX}"
RPC="${SOLANA_RPC_ENDPOINT:-https://rpc.magicblock.app/devnet}"
ROUTER="${ROUTER_ENDPOINT:-https://devnet-router.magicblock.app/}"
# Slot of the current devnet program deployment; every event it emits uses the v2 ABI.
V2_MIN_SLOT="${INDEXER_V2_MIN_SLOT:-526710948}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
lsl() { aws lightsail --region "$REGION" "$@"; }

log() { printf '\n==> %s\n' "$*"; }
need() { command -v "$1" >/dev/null || { echo "missing: $1" >&2; exit 1; }; }
need aws; need docker; need jq; need curl
aws lightsail push-container-image help >/dev/null 2>&1 || true

service_url() { lsl get-container-services --service-name "$1" --query 'containerServices[0].url' --output text; }
wait_service_ready() {
  until [[ "$(lsl get-container-services --service-name "$1" --query 'containerServices[0].state' --output text)" =~ ^(READY|RUNNING)$ ]]; do sleep 15; done
}
wait_service_running() {
  local s
  while :; do
    s="$(lsl get-container-services --service-name "$1" --query 'containerServices[0].state' --output text)"
    [[ "$s" == RUNNING ]] && return 0
    [[ "$s" == READY ]] && { echo "deployment of $1 did not stay up; check: aws lightsail get-container-log" >&2; return 1; }
    sleep 20
  done
}
push_image() { # service label context dockerfile [build args...]
  local svc="$1" label="$2" ctx="$3" file="$4"; shift 4
  docker build --platform linux/amd64 -f "$file" -t "lp-$label:latest" "$@" "$ctx" >&2
  lsl push-container-image --service-name "$svc" --label "$label" --image "lp-$label:latest" \
    | sed -n 's/.*"\(:[^"]*\)".*/\1/p' | tail -1
}

log "Database $DB"
if ! lsl get-relational-database --relational-database-name "$DB" >/dev/null 2>&1; then
  lsl create-relational-database --relational-database-name "$DB" \
    --relational-database-blueprint-id postgres_16 --relational-database-bundle-id micro_2_0 \
    --master-database-name leveraged_prediction --master-username lpadmin \
    --no-publicly-accessible --tags "${TAGS[@]}" >/dev/null
fi

log "Container services $IDX, $WEB"
lsl get-container-services --service-name "$IDX" >/dev/null 2>&1 || \
  lsl create-container-service --service-name "$IDX" --power nano --scale 1 --tags "${TAGS[@]}" >/dev/null
lsl get-container-services --service-name "$WEB" >/dev/null 2>&1 || \
  lsl create-container-service --service-name "$WEB" --power micro --scale 1 --tags "${TAGS[@]}" >/dev/null
wait_service_ready "$IDX"; wait_service_ready "$WEB"
IDX_URL="$(service_url "$IDX")"; IDX_URL="${IDX_URL%/}"
WEB_URL="$(service_url "$WEB")"; WEB_URL="${WEB_URL%/}"

log "Waiting for $DB"
until [[ "$(lsl get-relational-database --relational-database-name "$DB" --query 'relationalDatabase.state' --output text)" == available ]]; do sleep 30; done
DB_HOST="$(lsl get-relational-database --relational-database-name "$DB" --query 'relationalDatabase.masterEndpoint.address' --output text)"
DB_PASS="$(lsl get-relational-database-master-user-password --relational-database-name "$DB" --query masterUserPassword --output text)"
DB_PASS_ENC="$(jq -rn --arg p "$DB_PASS" '$p|@uri')"
DATABASE_URL="postgresql://lpadmin:${DB_PASS_ENC}@${DB_HOST}:5432/leveraged_prediction?sslmode=require"
unset DB_PASS DB_PASS_ENC

log "Indexer + API image"
IDX_IMAGE="$(push_image "$IDX" indexer "$ROOT" "$ROOT/services/indexer/docker/Dockerfile.fly")"
[[ -n "$IDX_IMAGE" ]] || { echo "indexer image push failed" >&2; exit 1; }

COMMON_ENV="$(jq -n --arg db "$DATABASE_URL" --arg rpc "$RPC" --arg router "$ROUTER" --arg pid "$PROGRAM_ID" \
  --arg mid "$MARKET_ID" --arg slot "$V2_MIN_SLOT" --arg cors "$WEB_URL" '{
  DATABASE_URL:$db, SOLANA_RPC_ENDPOINT:$rpc, ROUTER_ENDPOINT:$router, INDEXER_NETWORK:"devnet",
  LEVERAGED_PREDICTION_PROGRAM_ID:$pid, LEVERAGED_PREDICTION_MARKET_ID:$mid, INDEXER_V2_MIN_SLOT:$slot,
  API_CORS_ORIGINS:$cors, API_BIND_ADDR:"0.0.0.0:8080", INDEXER_HEALTH_BIND:"0.0.0.0:9090",
  API_DATABASE_POOL_SIZE:"5", INDEXER_DATABASE_POOL_SIZE:"3", API_MAX_CONCURRENT_REQUESTS:"256",
  API_MAX_STALENESS_SECONDS:"120", API_QUERY_TIMEOUT_MS:"2000", INDEXER_CATCHUP_LIMIT:"1000",
  INDEXER_MAX_STALENESS_SECONDS:"120", INDEXER_RECONNECT_SECONDS:"1", INDEXER_ROUTE_REFRESH_SECONDS:"30",
  LEADERBOARD_REFRESH_SECONDS:"30"}')"
IDX_DEPLOY="$(mktemp)"; trap 'rm -f "$IDX_DEPLOY" "${WEB_DEPLOY:-}"' EXIT
jq -n --arg img "$IDX_IMAGE" --argjson env "$COMMON_ENV" '{
  containers: {
    writer: {image:$img, environment:$env,
      command:["sh","-c","/usr/local/bin/leveraged-prediction-indexer migrate && exec /usr/local/bin/leveraged-prediction-indexer run"]},
    api: {image:$img, environment:$env, command:["/usr/local/bin/leveraged-prediction-api"], ports:{"8080":"HTTP"}}
  },
  publicEndpoint: {containerName:"api", containerPort:8080,
    healthCheck:{path:"/health/live", intervalSeconds:15, timeoutSeconds:5, healthyThreshold:2, unhealthyThreshold:5, successCodes:"200-499"}}
}' > "$IDX_DEPLOY"
lsl create-container-service-deployment --service-name "$IDX" --cli-input-json "file://$IDX_DEPLOY" >/dev/null
unset DATABASE_URL COMMON_ENV

log "Web image (NEXT_PUBLIC_INDEXER_API_URL=$IDX_URL)"
WEB_IMAGE="$(push_image "$WEB" web "$ROOT" "$ROOT/Dockerfile" \
  --build-arg NEXT_PUBLIC_SOLANA_RPC_ENDPOINT="$RPC" \
  --build-arg NEXT_PUBLIC_ROUTER_ENDPOINT="$ROUTER" \
  --build-arg NEXT_PUBLIC_LEVERAGED_PREDICTION_PROGRAM_ID="$PROGRAM_ID" \
  --build-arg NEXT_PUBLIC_LEVERAGED_PREDICTION_MARKET_ID="$MARKET_ID" \
  --build-arg NEXT_PUBLIC_SESSION_SETUP_LOOKUP_TABLE="$LOOKUP_TABLE" \
  --build-arg NEXT_PUBLIC_INDEXER_API_URL="$IDX_URL")"
[[ -n "$WEB_IMAGE" ]] || { echo "web image push failed" >&2; exit 1; }
WEB_ENV="$(jq -n --arg rpc "$RPC" --arg router "$ROUTER" --arg pid "$PROGRAM_ID" --arg mid "$MARKET_ID" \
  --arg mint "$COLLATERAL_MINT" --arg faucet "${DEVNET_FAUCET_AUTHORITY_BASE64:-}" '{
  PORT:"8080", SOLANA_RPC_ENDPOINT:$rpc, ROUTER_ENDPOINT:$router, LEVERAGED_PREDICTION_PROGRAM_ID:$pid,
  LEVERAGED_PREDICTION_MARKET_ID:$mid, LEVERAGED_PREDICTION_COLLATERAL_MINT:$mint}
  + (if $faucet != "" then {DEVNET_FAUCET_ENABLED:"1", DEVNET_FAUCET_AUTHORITY_BASE64:$faucet} else {} end)')"
WEB_DEPLOY="$(mktemp)"
jq -n --arg img "$WEB_IMAGE" --argjson env "$WEB_ENV" '{
  containers: {web: {image:$img, environment:$env, ports:{"8080":"HTTP"}}},
  publicEndpoint: {containerName:"web", containerPort:8080,
    healthCheck:{path:"/", intervalSeconds:15, timeoutSeconds:5, healthyThreshold:2, unhealthyThreshold:5, successCodes:"200-399"}}
}' > "$WEB_DEPLOY"
lsl create-container-service-deployment --service-name "$WEB" --cli-input-json "file://$WEB_DEPLOY" >/dev/null
unset WEB_ENV

log "Waiting for deployments"
wait_service_running "$IDX"; wait_service_running "$WEB"

log "Verify"
for u in "$WEB_URL/" "$IDX_URL/health/live" "$IDX_URL/health/ready" "$IDX_URL/v1/leaderboards?period=all&market_id=$MARKET_ID&limit=5"; do
  printf '%s  %s\n' "$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$u")" "$u"
done
echo; echo "Frontend: $WEB_URL"; echo "API:      $IDX_URL"
