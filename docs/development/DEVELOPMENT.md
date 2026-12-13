# Local development

## One-click

From the monorepo root:

```bat
quack.bat
```

Requires Postgres listening on `localhost:5432` with database/user `quack`.

## Backend independently

```powershell
cd backend
$env:DATABASE_URL = "postgres://quack:quack@localhost:5432/quack?sslmode=disable"
$env:APP_ENV = "development"
go run ./cmd/migrate
go run ./cmd/quack
```

## Frontend independently

```powershell
cd mobile
$env:EXPO_PUBLIC_API_URL = "http://localhost:8080"
npm ci
npx expo start --port 8081
```

## Reset local DEV database

```powershell
cd backend
$env:APP_ENV = "development"
$env:RESET_DEV_DB = "YES"
$env:DATABASE_URL = "postgres://quack:quack@localhost:5432/quack?sslmode=disable"
go run ./cmd/resetdev
```

Never point these commands at Azure / PROD.

## Port conflicts

Do not run Alongside (`alongside.bat`) and Quack (`quack.bat`) together — both use API `:8080` and Expo `:8081`.
