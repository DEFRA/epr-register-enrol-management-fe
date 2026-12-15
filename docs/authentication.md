# Authentication

This service authenticates regulator users via Defra Azure Entra ID (OIDC) and exposes a stub provider for local development and tests.

## Modes

| Mode            | When                                                                            | Behaviour                                                                                                               |
| --------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Real OAuth**  | `AUTH_STUB_ENABLED=false` (forced when `ENVIRONMENT=prod`)                      | Redirects to Azure Entra ID; stores user profile in the yar session                                                     |
| **Stub (dev)**  | `AUTH_STUB_ENABLED=true` (default when `ENVIRONMENT != prod`)                   | Local chooser at `/auth/stub/login` lets you select a fake regulator user                                               |
| **Hybrid**      | Stub mode plus `ENTRA_CLIENT_ID` and `ENTRA_DISCOVERY_URL` or `ENTRA_TENANT_ID` | The stub chooser also shows a "Sign in with Entra ID" button (`/auth/regulator/entra-id`) that runs the real OAuth flow |
| **Test bypass** | `NODE_ENV=test`                                                                 | Every request auto-authenticates; override role with `x-test-user-role` header                                          |

Hybrid mode (RA-537) is how `dev` (real Entra ID) and `test` / `perf-test`
(the Entra ID stub, `epr-register-enrol-entra-stub`, used by the automated
journey tests) run. Local runs leave the Entra variables blank, so only the
stub chooser is offered and no Entra ID service is needed.

### Entra ID endpoints (RA-537)

The authorize, token, JWKS, issuer and end-session endpoints are read from
the OpenID Connect discovery document at `ENTRA_DISCOVERY_URL`
(`src/server/common/helpers/auth/providers/azure-entra-id.js`), fetched
through the CDP outbound proxy and cached per process. When
`ENTRA_DISCOVERY_URL` is blank the Microsoft document for the tenant is used:
`https://login.microsoftonline.com/<ENTRA_TENANT_ID>/v2.0/.well-known/openid-configuration`.

The id_token `iss` claim is checked against the document's `issuer` value,
never against the URL the document was fetched from. The Entra ID stub is
fetched over its internal URL but issues tokens under its external one.
(Discovery URLs that end in `/.well-known/openid-configuration`, as both
Microsoft's and the stub's do, skip the library's issuer-versus-URL check for
exactly that reason.)

### Sign-in uses form_post (RA-880)

Sign-in is done by `@defra/hapi-auth-oidc`
(`src/server/common/helpers/auth/providers/entra-oidc-plugin.js`). It asks
Entra ID to return the authorisation code in a `form_post` body, so the
browser POSTs `code` and `state` to `/auth/regulator/callback` instead of
following a long URL. Before this, the code travelled in the callback URL and
the CDP WAF blocked over-long URLs with a 403, which signed some users out of
Case Management straight after signing in (it depended on the user's network).

- The plugin owns state, PKCE, the code exchange and id_token validation. It
  keeps its state in its own encrypted `hapi-auth-oidc` cookie, which is
  `SameSite=None; Secure` so the browser sends it on the cross-site POST back
  from Entra ID. The session cookie is `SameSite=Lax` and is **not** sent on
  that POST.
- The auth controller does what it always did once the plugin returns the
  claims: the role check, the assignable-users directory sync, resetting the
  session (session fixation), storing the user and `id_token` and stamping the
  concurrent-login registry.
- The page a user was returned to after signing in (RA-403) is stashed in the
  session before login. Because the session cookie is not sent on the callback
  POST, the confirmed target also travels in a short-lived `postLoginRedirect`
  cookie (`SameSite=None; Secure; HttpOnly`, encrypted and signed), which the
  callback reads, validates again and clears.
- In `form_post` mode (the default) the callback is POST only. A GET to it is
  a 404, so no code can arrive in a URL. `/auth/regulator/callback` is excluded from CSRF (`crumb`) because it
  is posted by Entra ID and cannot carry our token; `state` and PKCE protect it.
- `ENTRA_RESPONSE_MODE=query` is for setups where the browser cannot send the
  cross-site cookies `form_post` needs. `SameSite=None` cookies must be
  `Secure`, and browsers only accept `Secure` cookies over plain http on
  `localhost`, so a stack that serves the app and the stub over http on
  container hostnames (the `epr-register-enrol-mgmt-tests` compose stack)
  cannot use `form_post`. In `query` mode the callback is a GET, the code
  comes back in the URL, and the sign-in cookies are `SameSite=Lax`. Production
  and the deployed environments leave it at the default.
- The Entra ID stub supports `response_mode=form_post`
  (`epr-register-enrol-entra-stub`), so `test` and `perf-test` run the same
  path as production.

If discovery fails, sign-in shows the generic error page (502), the
callback returns to the login page, and sign-out still ends the local
session and lands on `/auth/logged-out`.

All routes are protected by `server.auth.default('session')`. Public routes (health, static assets, login pages) opt out with `auth: false`.

## Session lifetime (RA-857)

A session ends at whichever comes first:

- `SESSION_IDLE_TIMEOUT` (default 20 minutes) without an authenticated
  request, as in the operator frontend.
- `SESSION_CACHE_TTL` (4 hours) after sign-in, however active the session is.
  Each request records its time, which makes yar re-save the session and renew
  the cookie and cache TTLs, so the maximum is checked against `loginAt`, the
  sign-in time that `markLoginAndNotifyPrevious` (RA-462) records.

Both checks are in `src/server/common/helpers/auth/yar-session-auth.js`, shared
by the production and local stub `yar-session` schemes; the test bypass scheme
skips them. An ended session's RA-462 registry entry is dropped, then the
session is reset and the caller is sent to login, which returns them to the
page they asked for. Whether Entra ID asks for credentials again is up to its
own session; this service doesn't force it.

## Roles

RA-323: every caseworker holds the same role — `standard` — with no
permission tiering (previously there were separate `assign`,
`reaccreditation-decision-maker` and `team-leader` roles; these have been
removed, and every caseworker can now assign work items, extend/override an
SLA clock, and approve re-accreditations).

A caseworker's real identity still carries a nation role
(`role:nation-england` etc.) used only to default the worklist filter
(RA-125) — this is unrelated to permissions.

RA-335: a **support user** holds a separate role — `support-readonly` —
identified by a different Entra ID app role
(`ENTRA_SUPPORT_USER_ROLE_VALUE`). A session has exactly one of `standard`
or `support-readonly`, never both. Support users can sign in and view
everything a caseworker can, but:

- every route that mutates a work item requires `requireStandard`
  specifically (not just "any authenticated session") — a support user's
  session is rejected server-side with a 403 even if a disabled UI control
  is bypassed by a crafted request;
- Nunjucks templates read `user.isReadOnly` (set in
  `src/config/nunjucks/context/context.js`) to render every modifying
  action disabled instead of hiding it, so a support user sees exactly
  what a caseworker sees: a submit button gets `disabled: true`, and a
  navigational link (which has no native disabled state) is rendered as
  an inert `<span>` with no `href` via the `appActionLink` macro
  (`src/server/common/components/action-link/macro.njk`);
- the `/backend-status` diagnostic page is visible (nav link) and
  accessible only to a signed-in support user — not caseworkers, not
  signed-out visitors.

Real Entra ID login requires the caller's id_token `roles` claim to include
either the value configured by `ENTRA_REGULATOR_ROLE_VALUE` (caseworker) or
`ENTRA_SUPPORT_USER_ROLE_VALUE` (support user) — see below; a signed-in user
with neither is bounced back to the login page rather than granted a
session.

## Assignable-users directory (RA-446)

The "assign to" / "reassign" work item picker and the work items list's
"specific officer" filter are backed by
`src/server/work-items/core/assignees.js`. In stub-auth environments this
lists the stub login users. Wherever Entra ID sign-in is available it also
lists `src/server/common/helpers/auth/assignable-users-store.js` (RA-537: in
hybrid mode, after the stub users), which is a Redis-backed
directory populated incrementally as regulator-role users sign in (there's
no Graph API access to enumerate app-role group membership directly, so the
role check the OAuth callback already performs is reused instead of a
second source of truth):

- on every login where the `roles` claim includes
  `ENTRA_REGULATOR_ROLE_VALUE`, the caller's id/name/email/last-login are
  upserted (stored in a single Redis hash — production runs Redis Cluster,
  where a per-user-key design breaks `KEYS` fan-out and `MGET` across
  slots);
- on every login where it doesn't (including a caller who now only holds
  the support-user role, or neither role at all) any existing entry for
  that caller is removed — catches an active user whose role was revoked;
- every read also excludes and prunes any entry whose last login exceeds
  `ASSIGNABLE_USER_INACTIVITY_DAYS` (default 90), computed live rather than
  via a per-entry TTL, so lowering the value takes effect on the next read
  rather than only for entries written afterwards — catches a
  departed/revoked user who never signs in again to trigger the removal
  above.

A directory read or write failure is logged but degrades gracefully
(empty directory, or the stub users alone in hybrid mode / lookup miss) rather than failing sign-in or the
work-items list. A user who holds the role but has never logged in since
this shipped won't appear as assignable until their first login.

Use the helpers from `src/server/common/helpers/auth/auth-scopes.js` to
require a role at the framework level:

```javascript
import {
  requireStandard,
  requireSupportReadonly
} from '../common/helpers/auth/auth-scopes.js'

server.route({
  method: 'POST',
  path: '/work-items/{id}/assign',
  options: requireStandard,
  handler: assignController
})
```

## Environment variables

| Variable                          | Description                                                                                                                                                        | Default                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| `ENVIRONMENT`                     | Deployment environment name                                                                                                                                        | `local`                      |
| `AUTH_STUB_ENABLED`               | Enable stub auth. Defaults `true` when `ENVIRONMENT != prod`                                                                                                       | `true`                       |
| `AUTH_CALLBACK_BASE_URL`          | Base URL used to build OAuth callback redirect URI. Must be set to this environment's public URL outside local dev — boot fails otherwise (see `config.js`).       | `http://localhost:3000`      |
| `ENTRA_CLIENT_ID`                 | Azure Entra ID client ID                                                                                                                                           | _(empty)_                    |
| `ENTRA_CLIENT_SECRET`             | Azure Entra ID client secret                                                                                                                                       | _(empty)_                    |
| `ENTRA_RESPONSE_MODE`             | RA-880. How Entra ID returns the code: `form_post` (default, production) or `query` (plain-http setups on a host other than localhost, e.g. the e2e compose stack) | `form_post`                  |
| `ENTRA_TENANT_ID`                 | Azure Entra ID tenant ID. Used to derive the Microsoft discovery document URL when `ENTRA_DISCOVERY_URL` is blank                                                  | _(empty)_                    |
| `ENTRA_DISCOVERY_URL`             | RA-537. OpenID Connect discovery document for Entra ID: the Entra ID stub's on test/perf-test. Blank means the Microsoft document for `ENTRA_TENANT_ID`            | _(empty)_                    |
| `ENTRA_REGULATOR_ROLE_VALUE`      | RA-323. App role a signed-in user must hold to be treated as a caseworker. Unconfirmed pending sign-off.                                                           | `Waste.Regulator.Standard`   |
| `ENTRA_SUPPORT_USER_ROLE_VALUE`   | RA-335. App role a signed-in user must hold to be treated as a read-only support user.                                                                             | `Waste.SupportUser.ReadOnly` |
| `ASSIGNABLE_USER_INACTIVITY_DAYS` | RA-446. Days since last login before an entry in the real-Entra-ID assignable-users directory is pruned on read. TBC pending an access-review policy decision.     | `90`                         |

## Routes

| Method | Path                       | Notes                                                                                                                |
| ------ | -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| GET    | `/auth/regulator/login`    | Initiates OAuth (or redirects to stub chooser)                                                                       |
| GET    | `/auth/regulator/entra-id` | Hybrid mode only: initiates OAuth from the stub chooser's button                                                     |
| POST   | `/auth/regulator/callback` | OAuth callback — exchanges code for session. POST with the default `form_post`; GET when `ENTRA_RESPONSE_MODE=query` |
| GET    | `/auth/logout`             | Clears the session                                                                                                   |
| GET    | `/auth/stub/login`         | Stub chooser (stub mode only) — caseworker or support user (RA-335)                                                  |
| POST   | `/auth/stub/login`         | Submits stub user selection                                                                                          |
| GET    | `/backend-status`          | RA-335: support-user-only diagnostic page (`requireSupportReadonly`)                                                 |

## Tests

The test bypass auto-authenticates each request as the standard caseworker.
To test as a nation-scoped user (e.g. for the RA-125 default-filter), set
`x-test-user-role` to `nation-england`, `nation-scotland`, `nation-wales` or
`nation-northern-ireland`:

```javascript
const { statusCode } = await server.inject({
  method: 'GET',
  url: '/work-items',
  headers: { 'x-test-user-role': 'nation-england' }
})
```
