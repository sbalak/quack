# Quack client (`mobile/`)

Expo app for Quack books (phone and web). The API lives in [`../backend/`](../backend/) in this monorepo.

Sign in or create an account with email and password. The app authenticates with `Authorization: Bearer <token>`. Requests go to `EXPO_PUBLIC_API_URL`, or `http://localhost:8080` when that variable is unset.

## Run locally

From the monorepo root:

```bat
quack.bat
```

Starts the API and this Expo app (`http://localhost:8081`, API `http://localhost:8080`). Environment rules: [`../backend/ENVIRONMENTS.md`](../backend/ENVIRONMENTS.md).

Client-only (from `mobile/`):

```powershell
$env:EXPO_PUBLIC_API_URL = "http://localhost:8080"
npm ci
npx expo start --port 8081
```

```powershell
npx tsc --noEmit
npx expo export --platform web
```

Do not run `alongside.bat` and `quack.bat` together (ports `8080` / `8081`).

## Hosting

- Web UI: Azure Static Web Apps (manual workflow `.github/workflows/mobile-deploy.yml`).
- Native: EAS profiles in `eas.json` (`development`, `preview`, `production`).
- API: Azure Container Apps (`backend/`).

## Configuration

| Variable | Purpose |
|----------|---------|
| `EXPO_PUBLIC_API_URL` | API origin for local, web export, and EAS builds |

Do not put database credentials or other secrets in `EXPO_PUBLIC_*` variables.
