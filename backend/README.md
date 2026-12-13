# Quack API (`backend/`)

Go service for one person's books. Postgres holds the rows. Authentication uses email + password (`POST /v1/auth/register`, `POST /v1/auth/login`, `POST /v1/auth/logout`) with DB-backed opaque Bearer session tokens. Protected routes resolve `Authorization: Bearer <token>` to `users.id`, then every query uses Quack's own `users.id`. The client never sends `user_id`.

The Expo app lives in [`../mobile/`](../mobile/) in this monorepo. Module path remains `quack/server`.

## Run locally

From the monorepo root:

```bat
quack.bat
```

That starts migrate, API `http://localhost:8080`, and Expo `http://localhost:8081`. Close the window (or Ctrl+C) to stop everything.

| | Local DEV |
|--|-----------|
| API | `http://localhost:8080` |
| Expo | `http://localhost:8081` |
| Database | `postgres://quack:quack@localhost:5432/quack` |

Environment rules, reset, and promote checklist: [`ENVIRONMENTS.md`](./ENVIRONMENTS.md).

Do not run `alongside.bat` and `quack.bat` together (ports `8080` / `8081`).

Health check (no token): [http://localhost:8080/v1/health](http://localhost:8080/v1/health) → `{"ok":true}`.

Manual API-only run (from `backend/`):

```powershell
$env:DATABASE_URL = "postgres://quack:quack@localhost:5432/quack?sslmode=disable"
$env:APP_ENV = "development"
$env:PORT = "8080"
go run ./cmd/migrate
go run ./cmd/quack
```

```powershell
go test ./...
go build ./cmd/quack
```

Docker (from monorepo root):

```powershell
docker build -t quack-api ./backend
```

## Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres URL. Local uses `sslmode=disable`. |
| `PORT` | no | HTTP port. Default `8080`. |
| `APP_ENV` | no | `development` (local) or `production`. |

`GET /v1/health` and `/v1/auth/*` do not require a Bearer token. Every other `/v1` route requires `Authorization: Bearer <token>`.

## JSON

Responses use the camelCase names in `mobile/lib/api.ts` (`lineId`, `spentOn`, `nextDue`, `creditCards`, `pinnedScenarioId`, and so on). Money is a JSON number of rupees with two decimal places. Timestamps are RFC3339. Ids are uuids issued by the server.

`POST /v1/import` accepts the same object `toWireBook` sends, once per user. A second import returns 409. Legacy integer ids are remapped to uuids; overrides, actuals, placements, and spends follow the new ids. The response is the saved book.

Changing a template line's baseline amount writes `month_overrides` for the previous 36 months that do not already have an override, using the old amount. The current month and later months follow the new baseline. Actuals are not changed by that update. "Now" is the calendar month in Asia/Kolkata.

`POST /v1/lines/:id/actuals/:month/from-logged` sets that month's actual to `SUM(spends)` for this user, this line, and that `YYYY-MM`. Untagged spends are not included. The sum is done in SQL.

`GET /v1/export` is the book plus `balanceEvents` and `periodRollups`. Those history rows are written when a position current value, retirement balance, liability balance, or card amount used changes. `GET /v1/books` does not include them.

## Where to read the code

`cmd/quack/main.go` starts the process. `internal/httpapi/server.go` is the route list. `internal/httpapi/auth.go` handles email+password auth and resolves `Authorization: Bearer <token>` to `users.id`, then each handler calls `internal/store`. Money rounding is `internal/money`. Freeze and the India calendar are `internal/plan`.
