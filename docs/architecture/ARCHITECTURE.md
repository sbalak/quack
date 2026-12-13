# Quack architecture

## Monorepo structure

| Path | Responsibility |
|------|----------------|
| `backend/` | Go module `quack/server` — Chi `/v1` API, embedded SQL migrations, Docker image |
| `mobile/` | Expo SDK 57 app — Expo Router tabs, SecureStore sessions, web export |
| `docs/` | Architecture and development guides |
| `infrastructure/` | Documentation of existing Azure resources; IaC reserved |
| Root | `quack.bat` / `quack.ps1` local DEV launcher, GitHub Actions |

Backend and mobile stay independently buildable and deployable.

## Client–server interaction

1. Mobile/web calls `EXPO_PUBLIC_API_URL` (default `http://localhost:8080`).
2. Public routes: `GET /v1/health`, `POST /v1/auth/register`, `POST /v1/auth/login`, `POST /v1/auth/logout`.
3. All other `/v1` routes require `Authorization: Bearer <token>`.
4. JSON field names and money formatting are unchanged from the pre-monorepo API contract.

## Authentication flow

1. Register or login returns an opaque session token.
2. Server stores only SHA-256 of the token in `user_sessions` (30-day expiry).
3. Client stores the token in SecureStore (native) or localStorage (web).
4. Middleware resolves Bearer → user → book ownership/membership for data routes.
5. Logout deletes the session when a Bearer token is present.

## API architecture

- Entry: `backend/cmd/quack`
- Routes: `backend/internal/httpapi`
- Persistence: `backend/internal/store` (Postgres via pgx pool)
- Money / calendar / EMI helpers: `internal/money`, `internal/plan`
- Domain covers books, sharing, lines, spends, cards, liabilities, subscriptions, scenarios, import/export, history

## PostgreSQL

- Connection: `DATABASE_URL`
- Migrations: `backend/migrations/*.sql` embedded; applied by `cmd/migrate` or auto on API start when `APP_ENV=development`
- DEV reset: `cmd/resetdev` gated by `APP_ENV=development` + `RESET_DEV_DB=YES`
- PROD migrations are never automatic

## Deployment architecture

| Surface | Host |
|---------|------|
| API | Azure Container Apps (`quack-api`) from ACR image |
| Database | Azure PostgreSQL |
| Web | Azure Static Web Apps from `expo export --platform web` |
| Native | Expo Application Services (EAS) using `mobile/eas.json` |

## Independent release cycles

- Backend CI / deploy only watch `backend/**`.
- Mobile CI / deploy only watch `mobile/**`.
- Deploy workflows are `workflow_dispatch` + GitHub `production` environment — not tied to every merge.
- Schema promote and API/web deploys are separate deliberate steps (see `backend/ENVIRONMENTS.md`).
