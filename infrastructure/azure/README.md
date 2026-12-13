# Azure infrastructure

Live PROD resources already exist (created from the original single-repo deploys):

| Resource | Name / notes |
|----------|----------------|
| Resource group | `quack-rg` |
| Container Registry | `quackregistrysid.azurecr.io` |
| API | Container App `quack-api` |
| Database | Azure PostgreSQL |
| Web | Azure Static Web Apps |

This folder is reserved for future Bicep/Terraform. Provisioning is **not** checked in yet.

## How GitHub Actions deploys the backend

Workflow: [`.github/workflows/backend-deploy.yml`](../../.github/workflows/backend-deploy.yml)

1. Trigger: **manual** `workflow_dispatch` only (not on every push).
2. Requires GitHub Environment `production` approval when configured.
3. `azure/login` with OIDC using secrets `QUACKAPI_AZURE_*`.
4. Builds `backend/Dockerfile` with context `backend/`, pushes `quackregistrysid.azurecr.io/quack-api:<sha>`, updates Container App `quack-api` in `quack-rg`.
5. Postgres migrations are **not** auto-applied — run `go run ./cmd/migrate` against PROD `DATABASE_URL` deliberately before relying on new schema.

Mobile deploy is separate: [`.github/workflows/mobile-deploy.yml`](../../.github/workflows/mobile-deploy.yml) → Static Web Apps with `EXPO_PUBLIC_API_URL` from repo variables.

## Required secrets / variables

| Name | Used by |
|------|---------|
| `QUACKAPI_AZURE_CLIENT_ID` | Backend deploy OIDC |
| `QUACKAPI_AZURE_TENANT_ID` | Backend deploy OIDC |
| `QUACKAPI_AZURE_SUBSCRIPTION_ID` | Backend deploy OIDC |
| `QUACKAPI_REGISTRY_USERNAME` | ACR push |
| `QUACKAPI_REGISTRY_PASSWORD` | ACR push |
| `AZURE_STATIC_WEB_APPS_API_TOKEN_PROUD_WAVE_044AC3F00` | Mobile SWA deploy |
| `vars.EXPO_PUBLIC_API_URL` | Production API URL baked into web export |
