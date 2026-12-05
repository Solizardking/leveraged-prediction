# AWS deploy (devnet)

One script, `infra/aws/deploy.sh`, puts the whole stack on AWS Lightsail in `us-east-2`:

| Resource | Lightsail type | Size | Est. cost |
|---|---|---|---|
| `lp-db` | Managed PostgreSQL 16, private | `micro_2_0` (1 GB, 40 GB) | ~$15/mo |
| `lp-indexer` | Container service: `api` (public :8080) + `writer` (runs `migrate`, then `run`) | `nano` x1 | ~$7/mo |
| `lp-web` | Container service: Next.js `next start` | `micro` x1 | ~$10/mo |

About $32/mo in total. Everything is tagged `Project=leveraged-prediction` and runs on devnet only.

Lightsail was picked because it needs one IAM service (`infra/aws/iam-policy.json`) and no VPC,
IAM-role or load-balancer setup. Its container services and managed DB in the same region reach each
other privately, so the DB is never publicly accessible.

## Run

Requirements: AWS CLI v2, Docker, the [`lightsailctl`](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-install-software.html) plugin, `jq`, `curl`.

```bash
# optional: enable the devnet faucet (server-only, never committed)
export DEVNET_FAUCET_AUTHORITY_BASE64="$(base64 < ~/.config/solana/faucet.json)"
AWS_REGION=us-east-2 ./infra/aws/deploy.sh
```

The script is idempotent: re-running it rebuilds both images and pushes new deployments. At the end it
prints the frontend and API URLs and curls `/`, `/health/live`, `/health/ready` and `/v1/leaderboards`.

## Secrets

- The DB password is generated and stored by Lightsail (`get-relational-database-master-user-password`).
  The script reads it into memory only to build `DATABASE_URL` for the indexer containers.
- `DEVNET_FAUCET_AUTHORITY_BASE64` comes from your shell, never from the repo.
- `NEXT_PUBLIC_*` values are public program/mint/lookup-table addresses and endpoints, inlined at build time.

## Defaults (override with env vars)

`LEVERAGED_PREDICTION_PROGRAM_ID=LnZGGLELewDTyeGU2QiyrB7sZ3VJ4P9QpMQW85NAqhz`,
`LEVERAGED_PREDICTION_COLLATERAL_MINT=3cCynWiRDy4KJEowaEQC658RGd9oQnFXdCsPuWrpQ14b`,
`NEXT_PUBLIC_SESSION_SETUP_LOOKUP_TABLE=GesjB2CDFrCWzu1AiYir46ofWwjFAEsrjQiMqh8tcZWX`,
`INDEXER_V2_MIN_SLOT=526710948` (current devnet program deploy slot),
`SOLANA_RPC_ENDPOINT=https://rpc.magicblock.app/devnet`, `ROUTER_ENDPOINT=https://devnet-router.magicblock.app/`.

## Custom domain

`aws lightsail create-certificate` + `update-container-service --public-domain-names`, then a CNAME at
your DNS host. After that, re-run with the new origin so `API_CORS_ORIGINS` matches.

## Tear down

```bash
aws lightsail delete-container-service --service-name lp-web
aws lightsail delete-container-service --service-name lp-indexer
aws lightsail delete-relational-database --relational-database-name lp-db --skip-final-snapshot
```
