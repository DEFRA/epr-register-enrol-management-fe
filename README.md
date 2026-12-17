# EPR Register Enrol Management Frontend

A Node.js / [Hapi](https://hapi.dev/) frontend for the EPR Register case
management service. Built from
[cdp-node-frontend-template](https://github.com/DEFRA/cdp-node-frontend-template)
and styled with the [GOV.UK Design System](https://design-system.service.gov.uk/).

The frontend renders GDS-compliant pages and calls the
[`epr-register-enrol-management-be`](../epr-register-enrol-management-be/)
HTTP API server-to-server.

- [Requirements](#requirements)
- [Local development](#local-development)
- [Running with Docker Compose](#running-with-docker-compose)
- [Running the full stack](#running-the-full-stack)
- [Backend integration](#backend-integration)
- [Configuration](#configuration)
- [Testing](#testing)
- [SonarCloud](#sonarcloud)
  - [Running the SonarCloud scan locally](#running-the-sonarcloud-scan-locally)
- [Licence](#licence)

## Requirements

- Node.js 24+ (managed via [`nvm`](https://github.com/nvm-sh/nvm) — `nvm use`)
- npm 10+
- [Docker](https://www.docker.com/) and Docker Compose (for the Docker workflow)
- The [case management backend](../epr-register-enrol-management-be/)
  running on `http://localhost:8085` (see backend README)

## Local development

Install dependencies and start the dev server with hot reload:

```bash
nvm use
npm install
npm run dev
```

The frontend listens on `http://localhost:3000`. Routes:

- `/` — Home
- `/about` — About page
- `/backend-status` — Calls the backend's `/health` endpoint and renders
  the result. Use this to verify the integration is wired correctly.
- `/health` — Frontend health probe

The dev server uses CatboxMemory for session storage (no Redis required
locally) and serves Vite-built assets. Set `BACKEND_API_URL` to point at
a non-default backend location.

## Running with Docker Compose

The Compose stack builds the frontend image, the sibling backend image
and brings up Redis, MongoDB and Floci (AWS emulator):

```bash
docker compose up --build -d
```

Once healthy, browse to `http://localhost:3000`. The
`/backend-status` page should report **Reachable**, confirming the
frontend has called the backend's `/health` endpoint over the internal
Docker network.

Tear it down with:

```bash
docker compose down -v
```

> The frontend Compose file builds the backend image directly from the
> sibling repository at `../epr-register-enrol-management-be`. If
> you keep the two repos in different parent directories, adjust the
> `build:` path in [compose.yml](compose.yml) accordingly.

## Running the full stack

The simplest way to run both services together is the frontend's Compose
file (above) — it includes the backend, MongoDB and Redis.

If you'd rather run each repo's Compose stack independently, ensure they
share the `cdp-tenant` Docker network and that the frontend's
`BACKEND_API_URL` points at the backend service.

To run both natively (no Docker):

```bash
# In epr-register-enrol-management-be
docker compose up -d mongodb       # or run MongoDB locally
dotnet run --project Backend.Api --launch-profile Backend.Api

# In epr-register-enrol-management-fe
npm run dev
```

## Backend integration

- Backend client: [`src/server/common/helpers/backend-api/backend-api.js`](src/server/common/helpers/backend-api/backend-api.js)
- Status page controller: [`src/server/routes/backend-status/controller.js`](src/server/routes/backend-status/controller.js)
- Configuration key: `backendApi.url` (env: `BACKEND_API_URL`)

The backend is called using `undici`'s global `fetch` so it picks up the
forward-proxy configured in [`setup-proxy.js`](src/server/common/helpers/proxy/setup-proxy.js)
when running in environments that require it.

## Configuration

Configuration is managed via [`convict`](https://github.com/mozilla/node-convict) —
see [`src/config/config.js`](src/config/config.js) for the full schema, and
[`docs/cdp-deployment.md`](docs/cdp-deployment.md) for the full
per-environment required-secrets reference.

### Backend integration

| Variable                          | Default                 | Description                                                                                                                                                                                                                                                                                                             |
| --------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                            | `3000`                  | Frontend HTTP port                                                                                                                                                                                                                                                                                                      |
| `BACKEND_API_URL`                 | `http://localhost:8085` | Base URL of the case management backend                                                                                                                                                                                                                                                                                 |
| `BACKEND_API_CLIENT_ID`           | `frontend`              | Sent as `x-cdp-client-id` on every request to the backend                                                                                                                                                                                                                                                               |
| `BACKEND_API_SHARED_SECRET`       | _(blank)_               | **Secret.** HMAC-SHA256 key this app signs its outbound calls to `epr-register-enrol-management-be` with — must match management-be's `AUTH_SHARED_SECRET__MANAGEMENT_FE` exactly, and must be _distinct_ from `epr-register-enrol-backend`'s own management-be secret (RA-345). Blank locally means signing is a no-op |
| `BACKEND_API_TIMEOUT_MS`          | `5000`                  | Default backend request timeout                                                                                                                                                                                                                                                                                         |
| `BACKEND_API_DECISION_TIMEOUT_MS` | `60000`                 | Timeout for the re-accreditation decision call specifically (RA-410)                                                                                                                                                                                                                                                    |
| `BACKEND_API_QUERY_TIMEOUT_MS`    | `30000`                 | Timeout for the raise-query call specifically                                                                                                                                                                                                                                                                           |

### Session and cache

| Variable               | Default            | Description                                                                                                                                                                            |
| ---------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SESSION_CACHE_ENGINE` | `memory` (dev)     | `memory` or `redis`. Memory is ephemeral                                                                                                                                               |
| `REDIS_HOST`           | `127.0.0.1`        | Used when `SESSION_CACHE_ENGINE=redis`                                                                                                                                                 |
| `REDIS_TLS`            | `false`            | Enables TLS for the Redis connection                                                                                                                                                   |
| `REDIS_USERNAME`       | _(none)_           | Required (with `REDIS_PASSWORD`) whenever `REDIS_TLS=true` or `NODE_ENV=production`                                                                                                    |
| `REDIS_PASSWORD`       | _(none)_           | **Secret.** Required alongside `REDIS_USERNAME` under the same condition — boot fails loudly if `REDIS_HOST` is still localhost/blank, or either is blank, once that condition applies |
| `SESSION_IDLE_TIMEOUT` | `1200000` (20 min) | Milliseconds without an authenticated request before the session ends and the user is sent to sign in again (RA-857)                                                                   |

> Session storage uses CatboxMemory by default in development; Redis is
> only required for production-style local runs (e.g. via Compose). Both
> are intentionally ephemeral — the frontend holds no persistent data.

**Production secrets.** `SESSION_COOKIE_PASSWORD` must be set to a
unique ≥32-char secret per environment (provisioned via AWS Secrets
Manager — see [`docs/cdp-deployment.md`](docs/cdp-deployment.md)). The
public placeholder default ships only for local dev convenience; boot
fails loudly if it is still in use when `NODE_ENV=production` or
`SESSION_COOKIE_SECURE=true`.

### Entra ID (regulator/case-worker sign-in)

| Variable                 | Default                 | Description                                                                                                                                                                                                                                                                                                          |
| ------------------------ | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ENTRA_CLIENT_ID`        | _(blank)_               | **Secret.** Azure Entra ID app registration client ID                                                                                                                                                                                                                                                                |
| `ENTRA_CLIENT_SECRET`    | _(blank)_               | **Secret.** Paired client secret                                                                                                                                                                                                                                                                                     |
| `ENTRA_TENANT_ID`        | _(blank)_               | Azure AD tenant ID. Used to derive the Microsoft discovery document URL when `ENTRA_DISCOVERY_URL` is blank                                                                                                                                                                                                          |
| `ENTRA_DISCOVERY_URL`    | _(blank)_               | OpenID Connect discovery document the Entra ID endpoints are read from: the Entra ID stub's on `test`/`perf-test`                                                                                                                                                                                                    |
| `ENTRA_RESPONSE_MODE`    | `form_post`             | How Entra ID returns the authorisation code to `/auth/regulator/callback`: `form_post` (a POST body, so the WAF never sees a long URL; leave this for deployed environments) or `query` (a GET, for plain-http stacks on a host other than `localhost`, such as the e2e compose stack). See `docs/authentication.md` |
| `AUTH_CALLBACK_BASE_URL` | `http://localhost:3000` | Base URL used to build the Entra ID OAuth `redirect_uri`. Boot fails loudly outside `environment=local` if this is still the localhost default                                                                                                                                                                       |
| `AUTH_STUB_ENABLED`      | `true` (non-prod)       | Bypasses real OAuth, auto-authenticates as a fixed stub case-worker                                                                                                                                                                                                                                                  |

`ENTRA_CLIENT_ID` and `ENTRA_CLIENT_SECRET` are required at boot in
production whenever `AUTH_STUB_ENABLED=false`, and `GET /health/ready`
reports `ENTRA_DISCOVERY_URL or ENTRA_TENANT_ID` as missing when stub auth
is off and neither is set. Leave all of them blank for a local run under
stub auth. With stub auth on, setting `ENTRA_CLIENT_ID` plus
`ENTRA_DISCOVERY_URL` or `ENTRA_TENANT_ID` adds a "Sign in with Entra ID"
button to the stub login page (hybrid mode, used on `dev` and on
`test`/`perf-test` against the Entra ID stub) — see
[`docs/authentication.md`](docs/authentication.md).
Likewise, `AUTH_STUB_ENABLED` must be `false` when `ENVIRONMENT=prod` — the
stub auth provider auto-authenticates every request and bypasses real
OAuth, so boot fails loudly if stub auth is enabled in that environment. It
may be set to `true` in other deployed environments (e.g. `dev`, `test`)
while real OAuth is being wired up.

### HTTP Basic Auth (preview-environment gate)

| Variable             | Default  | Description                                                                                                                                                               |
| -------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_BASIC_ENABLED` | `false`  | Gate the whole app behind HTTP basic auth (e.g. for a preview environment). Requires `BASIC_USER` and `BASIC_PASSWD` — boot fails loudly if either is empty while enabled |
| `BASIC_USER`         | _(none)_ | Username for HTTP basic auth                                                                                                                                              |
| `BASIC_PASSWD`       | _(none)_ | **Secret.** Password for HTTP basic auth                                                                                                                                  |

**HTTP basic auth.** When `AUTH_BASIC_ENABLED=true`, every request must
carry an `Authorization: Basic` header matching `BASIC_USER`/`BASIC_PASSWD`,
except `/health`, `/favicon.ico`, `/public/**` and the OAuth callback route
— see [`basic-auth-plugin.js`](src/server/common/helpers/auth/basic-auth-plugin.js)
for the exact exclusion list. This sits in front of, and is independent
from, the app's own OAuth/stub auth — it's intended for gating access to a
whole preview environment rather than replacing user sign-in.

### File download and feature flags

| Variable                     | Default                           | Description                                                                                                                                                                                                         |
| ---------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FILE_UPLOAD_S3_BUCKET`      | `epr-register-enrol-file-uploads` | S3 bucket sampling-plan/BES-evidence files are downloaded from — fallback used only when an individual file record has no bucket of its own. Must match `epr-register-enrol-frontend`'s own `FILE_UPLOAD_S3_BUCKET` |
| `WORK_ITEM_CREATION_ENABLED` | `true`                            | Feature flag (RA-127) gating the demo "create a work item" form and button. When off, those routes aren't mounted (404)                                                                                             |

> `WORK_ITEM_CREATION_ENABLED` currently defaults to `true` in **every**
> environment, including production — [`docs/cdp-deployment.md`](docs/cdp-deployment.md)
> currently states it defaults to `false` in production, which no longer
> matches `src/config/config.js` (there's no environment-conditional branch
> there). Worth reconciling that doc against the code: as written today the
> demo flow is on in prod unless something outside this repo's visibility
> (AWS Secrets Manager) overrides it.

### Analytics and cookie consent

| Variable                     | Default   | Description                                                                                     |
| ---------------------------- | --------- | ----------------------------------------------------------------------------------------------- |
| `ANALYTICS_ENABLED`          | `false`   | Shows the cookie banner, the analytics section of `/cookies`, and allows Tag Manager in the CSP |
| `ANALYTICS_GTM_CONTAINER_ID` | _(blank)_ | Google Tag Manager container id (`GTM-XXXXXXX`), loaded only for visitors who accept analytics  |

Both must be set for any of this to switch on; with neither set, the service
asks for no consent and allows no analytics. If `ANALYTICS_ENABLED` is `true`
but the id is blank or isn't a `GTM-` id, the service logs an error at startup
and stays off.

The container is loaded by `src/client/javascripts/analytics.js` rather than
Google's inline snippet, which the CSP refuses. The page only carries the
container id once the visitor has accepted, so rejecting or withdrawing
consent stops it loading on the next page. What the container then sends
(the GA4 tag and its settings) is configured in Tag Manager, not here. The
CSP allows the Tag Manager and GA4 origins only: Custom HTML tags and GTM's
noscript iframe are blocked.

Per-environment values are listed in
[`docs/cdp-deployment.md`](docs/cdp-deployment.md).

### Example local/testing values

```bash
BACKEND_API_SHARED_SECRET=local-dev-backend-shared-secret-not-real
SESSION_COOKIE_PASSWORD=the-password-must-be-at-least-32-characters-long
FILE_UPLOAD_S3_BUCKET=epr-register-enrol-file-uploads
ANALYTICS_ENABLED=true
ANALYTICS_GTM_CONTAINER_ID=GTM-LOCAL0000
```

No Entra ID values are needed for a local run: `AUTH_STUB_ENABLED=true` is
the local default and the stub login is the only sign-in offered.

`GTM-LOCAL0000` is a placeholder that switches the cookie banner on locally;
there is no such container, so nothing reports to it.

See [`src/config/config.js`](src/config/config.js) for the full schema.

## Testing

```bash
npm test
```

Tests run with [Vitest](https://vitest.dev/) and start the Hapi server
with `server.inject` for route-level assertions. The backend client is
covered by unit tests with a mocked `fetch`.

## Deployment

This service targets the CDP platform. See
[`docs/cdp-deployment.md`](docs/cdp-deployment.md) for the container port,
required environment variables, secrets, AWS resources and Squid proxy
allow-list.

## SonarCloud

### Running the SonarCloud scan locally

`scripts/sonar.sh` runs the same SonarCloud pull-request analysis CI runs, from your machine,
so you can see the quality gate result without waiting for CI. The analysis runs on SonarCloud
itself, so it uses the same quality profiles and quality gate as CI. It scans your working tree,
uncommitted changes included, and prints the gate, the PR's issues, security hotspots, and the
files with uncovered or duplicated new lines.

```bash
scripts/sonar.sh                 # scan as this branch's open PR
scripts/sonar.sh --pr 123        # scan as a specific PR
scripts/sonar.sh --report-only   # print the PR's latest result: no scan, no token
scripts/sonar.sh --check-token   # check your token is set up
```

It runs `npm test` first for coverage, with the Node version in `.nvmrc` (via nvm), as CI does. Exit code: 0 if the gate passed, 1 if it failed, 2 if the scan could not run
(the message says why).

Before your first scan:

1. **Get a token.** Sign in at <https://sonarcloud.io> with GitHub, then generate a token at
   <https://sonarcloud.io/account/security>. Your account must be a member of the `defra`
   organisation; if `--check-token` says it isn't, ask a DEFRA SonarCloud org admin to add you.
   Don't use CI's token secret.
2. **Save it** to `~/.config/sonarcloud/token`, readable only by you. This reads it without
   echoing it or putting it in your shell history:

   ```bash
   mkdir -p ~/.config/sonarcloud && (umask 077 && read -rsp 'Token: ' t && echo "$t" > ~/.config/sonarcloud/token); echo
   ```

   The file is outside every repo, so it can't be committed, and every repo, worktree and shell
   on the machine finds it — AI agents' shells included. An exported `SONAR_TOKEN` takes
   precedence over the file, for containers and CI-like setups.

3. **Check it:** `scripts/sonar.sh --check-token` should print `token OK`.
4. **Open a PR** for your branch (a draft is fine). SonarCloud judges new code against the PR's
   base branch, so the scan needs one.

It needs `git`, `gh` (signed in), `curl`, `jq` and npm with dependencies installed (`npm ci`), and nvm with the `.nvmrc` Node version. The scanner downloads its own Java
runtime. A local scan replaces the PR's SonarCloud result, and its `SonarCloud Code Analysis`
check on GitHub, until CI scans again. Tokens expire on the date set when you created them;
`--check-token` then says the token is not valid — generate a new one and save it the same way.

## Licence

THIS INFORMATION IS LICENSED UNDER THE CONDITIONS OF THE OPEN GOVERNMENT
LICENCE found at: <http://www.nationalarchives.gov.uk/doc/open-government-licence/version/3>.
