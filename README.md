# Quack

Personal finance and financial planning — books, income/expenses, commitments, investments, loans, credit cards, subscriptions, and scenarios.

| Folder | What it does |
|--------|----------------|
| [`backend/`](backend/) | Go REST API (`/v1`), PostgreSQL migrations, Docker image for Azure Container Apps |
| [`mobile/`](mobile/) | Expo app (phone + web) — Dashboard, Month, Spend, Bills, Wealth |
| [`docs/`](docs/) | Architecture and local development notes |
| [`infrastructure/`](infrastructure/) | Azure stack notes (live resources already exist; IaC reserved) |
| [`.github/workflows/`](.github/workflows/) | Path-filtered CI; deploy workflows are **manual only** |

## Technology

| Layer | Stack |
|-------|--------|
| Backend | Go 1.24, Chi, pgx/v5, PostgreSQL, opaque Bearer sessions |
| Frontend | Expo SDK 57, React Native 0.86, React 19, TypeScript 6, Expo Router, SecureStore |
| Database | Local Postgres (DEV) · Azure PostgreSQL (PROD) |
| Deploy | API → Azure Container Apps · Web → Azure Static Web Apps · Native → EAS |

## Prerequisites

- Go 1.24+
- Node.js 22+ and npm
- Local PostgreSQL with database/user `quack` on `localhost:5432`
- Docker (optional, for image builds)

## Quick start (Windows)

From this repo root:

```bat
quack.bat
```

Starts migrate, API on `http://localhost:8080`, Expo on `http://localhost:8081`. Close the window (or Ctrl+C) to stop everything.

**Do not run `alongside.bat` and `quack.bat` at the same time** (ports 8080 / 8081).

### Backend only

```powershell
cd backend
$env:DATABASE_URL = "postgres://quack:quack@localhost:5432/quack?sslmode=disable"
$env:APP_ENV = "development"
$env:PORT = "8080"
go run ./cmd/migrate
go run ./cmd/quack
```

Health: http://localhost:8080/v1/health → `{"ok":true}`

### Frontend only

```powershell
cd mobile
$env:EXPO_PUBLIC_API_URL = "http://localhost:8080"
npm ci
npx expo start --port 8081
```

## Environment configuration

| Variable | Where | Purpose |
|----------|--------|---------|
| `DATABASE_URL` | backend | Postgres connection (required) |
| `APP_ENV` | backend | `development` or `production` |
| `PORT` | backend | HTTP port (default `8080`) |
| `EXPO_PUBLIC_API_URL` | mobile | API origin (default `http://localhost:8080`) |

Never put database passwords or signing secrets in `EXPO_PUBLIC_*` variables.

DEV vs PROD rules: [`backend/ENVIRONMENTS.md`](backend/ENVIRONMENTS.md).

## Tests and builds

```powershell
cd backend
go test ./...
go vet ./...
go build ./cmd/quack
```

```powershell
# from repo root
docker build -t quack-api ./backend
```

```powershell
cd mobile
npm ci
npx tsc --noEmit
npx expo export --platform web
```

## Deployment architecture

- **API:** Docker image → Azure Container Registry → Azure Container App `quack-api` in `quack-rg`
- **Web:** Expo web export → Azure Static Web Apps
- **Native:** EAS profiles in `mobile/eas.json` (no automatic store submit from CI)
- **Migrations:** never auto-run on deploy — apply deliberately with PROD credentials

Deploy workflows use `workflow_dispatch` and a GitHub `production` environment so nothing ships until you run them and approve.

## Database migration safety

1. Local laptop = DEV. Azure = PROD (frozen until deliberate promote).
2. Never wipe or migrate PROD from a casual local session.
3. `resetdev` requires `APP_ENV=development` and `RESET_DEV_DB=YES`.
4. After MVP squash (`0001_mvp.sql`), only **add** new migration files — do not rewrite applied history on live PROD.

## Git history

`backend/` and `mobile/` were imported with `git subtree` from `quack-server` and `quack-client`. Original repositories are left intact.

## Documentation

| Doc | Location |
|-----|----------|
| Architecture | [docs/architecture/ARCHITECTURE.md](docs/architecture/ARCHITECTURE.md) |
| Development | [docs/development/DEVELOPMENT.md](docs/development/DEVELOPMENT.md) |
| Environments | [backend/ENVIRONMENTS.md](backend/ENVIRONMENTS.md) |
| Contributing | [CONTRIBUTING.md](CONTRIBUTING.md) |
