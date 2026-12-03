import { config } from '#/config/config.js'
import {
  ROLE_NATION_ENGLAND,
  ROLE_NATION_NORTHERN_IRELAND,
  ROLE_NATION_SCOTLAND,
  ROLE_NATION_WALES,
  ROLE_STANDARD,
  ROLE_SUPPORT_READONLY
} from '#/server/common/helpers/auth/auth-scopes.js'
import {
  confirmPostLoginRedirect,
  popPostLoginRedirect
} from '#/server/common/helpers/auth/auth-redirect.js'
import { markLoginAndNotifyPrevious } from '#/server/common/helpers/auth/concurrent-login.js'
import { isEntraIdConfigured } from '#/server/common/helpers/auth/providers/azure-entra-id.js'

/**
 * Static directory of stub assignable users. Exported for the assignee-
 * picker so the assign UI has real names to list. RA-323: every caseworker
 * has the same role, so this is just a directory of names — not a set of
 * permission tiers.
 */
export const STUB_USERS = [
  {
    id: 'stub-caseworker-1',
    name: 'Stub Caseworker One',
    email: 'caseworker-1@stub.example',
    roles: [ROLE_STANDARD]
  },
  {
    id: 'stub-caseworker-2',
    name: 'Stub Caseworker Two',
    email: 'caseworker-2@stub.example',
    roles: [ROLE_STANDARD]
  },
  {
    id: 'stub-caseworker-3',
    name: 'Stub Caseworker Three',
    email: 'caseworker-3@stub.example',
    roles: [ROLE_STANDARD]
  }
]

const NATION_OPTIONS = [
  { value: '', label: 'None (see all nations)', role: null },
  { value: 'England', label: 'England', role: ROLE_NATION_ENGLAND },
  { value: 'Scotland', label: 'Scotland', role: ROLE_NATION_SCOTLAND },
  { value: 'Wales', label: 'Wales', role: ROLE_NATION_WALES },
  {
    value: 'NorthernIreland',
    label: 'Northern Ireland',
    role: ROLE_NATION_NORTHERN_IRELAND
  }
]

function viewData(overrides = {}) {
  return {
    nationOptions: NATION_OPTIONS,
    ...overrides
  }
}

export function stubLoginGetController(request, h) {
  confirmPostLoginRedirect(request)

  const entraIdConfigured = isEntraIdConfigured(config)
  return h.view(
    'auth/stub/login',
    viewData({ entraIdConfigured, rt: request.query.rt ?? '' })
  )
}

// RA-335. Fixed stub identity for the read-only support user path — there's
// no nation/assignee concept for support users, so unlike the caseworker
// login this isn't derived from STUB_USERS.
const STUB_SUPPORT_USER = {
  id: 'stub-support-user',
  name: 'Stub Support User',
  email: 'support@stub.example'
}

export async function stubLoginPostController(request, h) {
  const { nation, loginAs } = request.payload ?? {}
  const role = loginAs === 'support' ? ROLE_SUPPORT_READONLY : ROLE_STANDARD

  const redirectTo = popPostLoginRedirect(request, role, '/work-items')

  // RA-299 AC10/14: mirror the real OAuth callback's yar.reset() so a stub
  // (re-)login also drops any session-persisted filters (e.g. the
  // work-items list's last-applied query, RA-299) — a new session must
  // never inherit filter state from whoever was previously "logged in".
  // RA-857: it also clears reauthRequiredAt and lastActivityAt, so a stub
  // sign-in after an idle timeout starts a fresh idle clock.
  request.yar.reset()

  if (loginAs === 'support') {
    const supportUser = {
      ...STUB_SUPPORT_USER,
      roles: [ROLE_SUPPORT_READONLY],
      scope: [ROLE_SUPPORT_READONLY]
    }
    request.yar.set('user', supportUser)
    await markLoginAndNotifyPrevious(request, supportUser.id)
    return h.redirect(redirectTo)
  }

  const nationOption = NATION_OPTIONS.find((n) => n.value === (nation ?? ''))
  const nationRole = nationOption?.role ?? null

  const roles = nationRole ? [ROLE_STANDARD, nationRole] : [ROLE_STANDARD]

  const nationSuffix = nationOption?.value ? ` (${nationOption.label})` : ''

  // Base the logged-in identity on the first assignable-users directory
  // entry so id AND name match exactly — the "My work items" (assigned to
  // me) filter relies on this identity being the same one that appears in
  // the assign-to-anyone picker.
  const [defaultUser] = STUB_USERS
  const user = {
    id: defaultUser.id,
    name: `${defaultUser.name}${nationSuffix}`,
    email: defaultUser.email,
    roles,
    scope: roles
  }

  request.yar.set('user', user)
  await markLoginAndNotifyPrevious(request, user.id)
  return h.redirect(redirectTo)
}
