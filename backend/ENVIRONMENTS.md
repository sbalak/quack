# Quack environments

**Local laptop = DEV.** Azure Container App / Azure Postgres = **PROD (frozen)**. Iterate only on local until you explicitly promote.

| | DEV (local) — default | PROD (Azure) — frozen |
|--|----------------------|------------------------|
| Launcher | monorepo root `quack.bat` | controlled deploy |
| API `APP_ENV` | `development` | `production` |
| Database | `postgres://quack:quack@localhost:5432/quack` | Azure Postgres (current Container App) |
| API host | `http://localhost:8080` | Container App URL |
| Client | Expo → `localhost:8080` (`:8081` Metro) | SWA → prod API URL |
| Who migrates | `quack.bat` / `go run ./cmd/migrate` from `backend/` | Explicit promote only |

## Local one-click

From the monorepo root (`Repositories\quack\`):

```bat
quack.bat
```

Starts migrate, API `:8080`, Expo `:8081`. Closing that window (or Ctrl+C) stops them all.

**Do not run `alongside.bat` and `quack.bat` at the same time** — both claim API `:8080` and Metro `:8081`.

## Rules

1. **Never wipe or migrate PROD** from a casual local session. `go run ./cmd/resetdev` requires `APP_ENV=development` and `RESET_DEV_DB=YES`.
2. **Schema changes:** edit/add migrations in git → apply on local DEV → smoke test → promote deliberately with PROD credentials.
3. **Migrations are squashed to** `migrations/0001_mvp.sql` for MVP. After a live PROD baseline, only add new files (`0002_…`); do not rewrite `0001_mvp.sql` on live PROD.
4. Current Azure PROD may still have historical `001`–`009` migration rows. First squashed promote is a deliberate cutover (stamp/baseline or one-time prod reset), not accidental.

## Reset DEV and re-apply MVP schema

```powershell
# From backend/ — wipes LOCAL quack DB only:
$env:APP_ENV = "development"
$env:RESET_DEV_DB = "YES"
$env:DATABASE_URL = "postgres://quack:quack@localhost:5432/quack?sslmode=disable"
go run ./cmd/resetdev
```

## Promote to PROD (controlled)

1. Merge + tag the release.
2. Apply migrations with PROD `DATABASE_URL` only (`APP_ENV=production`, never `RESET_DEV_DB`).
3. Deploy API Container App (manual workflow), then SWA with `EXPO_PUBLIC_API_URL` pointing at PROD.
4. Do not connect Azure or wipe PROD from a normal local DEV session.
