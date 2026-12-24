# ProMarket

[![Build Status](https://img.shields.io/badge/build-in_progress-yellow)]()

## Overview

ProMarket is a marketplace for service professionals in Israel: professionals pay a small monthly subscription,
publish a business page and are rated by verified customers. Start with [docs/50_ProMarket_Overview.md](docs/50_ProMarket_Overview.md).

The code base was copied once from the Tempo platform on 2026-12-24; the two projects are independent. The studio
features that came with the copy are being removed ([docs/57](docs/57_Studio_Removal_Plan.md)). The repository is private.

## Structure

```
promarket/
├── apps/           # Frontend applications
├── backend/        # .NET backend services
├── infrastructure/ # Infrastructure scripts & configs
├── tests/          # Test projects
├── contracts/      # API contracts & schemas
├── tools/          # Development tools
└── docs/           # Documentation
```

## Prerequisites

- .NET 10 SDK
- Node.js 22+
- PNPM 10+
- Docker & Docker Compose

## Getting Started

```bash
# Clone the repo
git clone https://github.com/ofirbnaim1/pro-marketplace.git
cd pro-marketplace

# Build .NET backend
dotnet restore ProMarket.sln
dotnet build ProMarket.sln

# Install frontend/infrastructure dependencies
pnpm install

# Start local dependencies (PostgreSQL, Azurite)
docker compose -f docker-compose.local.yml up -d

# Run the API (Kestrel locally; auto-detects Lambda when deployed)
dotnet run --project backend/ProMarket.Api

# Sign in locally by phone (M-6, docs/56 section 3.6): the code is printed in this terminal, no WhatsApp.
# Set VITE_PHONE_SIGN_IN=true (and VITE_API_URL empty) in apps/client-web/.env.local and apps/admin-web/.env.local.
PROMARKET_LOCAL_PHONE_SIGN_IN=true dotnet run --project backend/ProMarket.Api

# Run the database migrator locally (see backend/ProMarket.DatabaseMigrator).
# SSL is off by default here because the docker-compose PostgreSQL has no TLS;
# set DATABASE_SSL_MODE=Require for a database that needs it. The deployed
# Lambda always requires SSL.
DATABASE_HOST=localhost DATABASE_PORT=5432 DATABASE_NAME=promarket \
  DATABASE_MASTER_USERNAME=promarket DATABASE_MASTER_PASSWORD=promarket \
  dotnet run --project backend/ProMarket.DatabaseMigrator
```

## Required commands

```bash
dotnet restore
dotnet build
dotnet test

pnpm install
pnpm build
pnpm test
pnpm lint

cd infrastructure
pnpm test
npx cdk synth
npx cdk diff      # requires AWS credentials for the target account
npx cdk deploy 'ProMarketDev/*' --require-approval never
```

See [`infrastructure/README.md`](infrastructure/README.md) for the full CDK
stack list, environment configuration reference, GitHub OIDC setup steps,
cost-sensitive decisions and known limitations.

## Deploying development and running the smoke test

`deploy-development.yml` uses AWS OIDC (no static AWS keys). Until ProMarket has its own
environment (docs/58 task E-1) it runs by hand only, not on push to `main`. To run the smoke test manually
against an already-deployed environment:

```bash
node tools/scripts/smoke-test.mjs --api-url https://<api-id>.execute-api.eu-central-1.amazonaws.com --environment dev
```

## License

MIT
