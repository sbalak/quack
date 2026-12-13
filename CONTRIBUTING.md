# Contributing to Quack

## Repository layout

| Folder | Role |
|--------|------|
| `backend/` | Go HTTP API, migrations, Docker image |
| `mobile/` | Expo Router app (phone + web) |
| `docs/` | Architecture and development notes |
| `infrastructure/` | Azure notes and future IaC placeholders |

## Prerequisites

- Go 1.24+
- Node.js 22+ and npm
- Local PostgreSQL (`quack` / `quack` on `localhost:5432`)

## Local development

```powershell
.\quack.bat
```

Or run backend and mobile independently (see root README).

## Checks before opening a PR

```powershell
cd backend
gofmt -w .
go vet ./...
go test ./...
go build ./cmd/quack

cd ../mobile
npm ci
npx tsc --noEmit
```

## Commits

- Keep backend and mobile changes scoped and reviewable.
- Schema: MVP is `backend/migrations/0001_mvp.sql`. After PROD baseline, only **add** new numbered files.
- Do not commit secrets, `.env`, or production credentials.
- Do not upgrade dependencies unless explicitly requested.
- Do not auto-deploy or migrate production as part of routine PRs.

## CI

Path-filtered workflows under `.github/workflows/`. Deploy workflows are **manual** (`workflow_dispatch`) and gated by the GitHub `production` environment.
