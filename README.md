# Quack

Personal finance app: Go API in `backend/`, Expo app in `mobile/`.

## Setup

- Windows with SQL Server LocalDB (`sqllocaldb`, `sqlcmd`)
- Go 1.25+
- Node.js 22+ and npm

Local DEV uses Windows auth against `(localdb)\MSSQLLocalDB`, database `quack-db`.

Optional `backend/.env` (only if you are not using the LocalDB defaults):

```
APP_ENV=development
PORT=8080
SQLSERVER_AUTH=windows
SQLSERVER_HOST=(localdb)\MSSQLLocalDB
SQLSERVER_DATABASE=quack-db
SQLSERVER_ENCRYPT=false
```

Hosted SQL Server uses `SQLSERVER_AUTH=sql` plus `SQLSERVER_HOST`, `SQLSERVER_PORT`, `SQLSERVER_DATABASE`, `SQLSERVER_USER`, `SQLSERVER_PASSWORD`, and `SQLSERVER_ENCRYPT=true`.

## Run

From this folder:

```bat
quack.bat
```

That starts LocalDB, migrates, API on `http://localhost:8080`, and Expo on `http://localhost:8081`. Close the window (or Ctrl+C) to stop everything.

Do not run `alongside.bat` at the same time (ports 8080 / 8081).

Health: http://localhost:8080/v1/health → `{"ok":true}`

### Backend only

```powershell
cd backend
$env:APP_ENV = "development"
$env:PORT = "8080"
go run ./cmd/migrate
go run ./cmd/quack
```

### Frontend only

```powershell
cd mobile
$env:EXPO_PUBLIC_API_URL = "http://localhost:8080"
npm ci
npx expo start --port 8081
```

### Reset local DEV database

```powershell
cd backend
$env:APP_ENV = "development"
$env:RESET_DEV_DB = "YES"
go run ./cmd/resetdev
```

## Tests

```powershell
cd backend
go test ./...
```

```powershell
cd mobile
npm ci
npx tsc --noEmit
```
