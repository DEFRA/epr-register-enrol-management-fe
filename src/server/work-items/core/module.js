/**
 * Validate the shape of a work item module.
 *
 * Each module must export at minimum:
 *   - `type`:   the IWorkItemType-shaped object describing the work item type
 *   - `register(server)`: an async function that wires the module into Hapi
 *     (registers its routes, view paths, etc.). Treat it as a Hapi plugin's
 *     `register` callback that operates on the already-built `server`.
 *
 * The `type` block is declarative — it mirrors the backend `IWorkItemType`
 * contract so the frontend can answer "what tasks / actions are available?"
 * without round-tripping. The full state machine must be present at boot so
 * configuration mistakes fail loudly rather than silently mis-rendering a
 * detail page or letting the engine reject every action at runtime.
 *
 * Throws on the first invalid module.
 */
export function assertValidWorkItemModule(mod) {
  if (!mod || typeof mod !== 'object') {
    throw new Error('Work item module must be an object')
  }
  if (
    !mod.type ||
    typeof mod.type.id !== 'string' ||
    mod.type.id.trim() === ''
  ) {
    throw new Error(
      'Work item module must export a `type` with a non-empty string id'
    )
  }

  const type = mod.type
  const typeId = type.id

  if (typeof mod.register !== 'function') {
    throw new TypeError(
      `Work item module "${typeId}" must export an async \`register(server)\` function`
    )
  }

  if (
    typeof type.templateVersion !== 'string' ||
    type.templateVersion.trim() === ''
  ) {
    throw new Error(
      `Work item type "${typeId}" must declare a non-empty string \`templateVersion\``
    )
  }

  if (!Array.isArray(type.states) || type.states.length === 0) {
    throw new Error(
      `Work item type "${typeId}" must declare a non-empty \`states\` array`
    )
  }

  const stateIds = new Set()
  for (const state of type.states) {
    if (!state || typeof state.id !== 'string' || state.id.trim() === '') {
      throw new Error(
        `Work item type "${typeId}" has a state with a missing or non-string \`id\``
      )
    }
    if (stateIds.has(state.id)) {
      throw new Error(
        `Work item type "${typeId}" has duplicate state id "${state.id}"`
      )
    }
    stateIds.add(state.id)
  }

  const initialStateId =
    typeof type.initialState === 'string'
      ? type.initialState
      : type.initialState?.id
  if (typeof initialStateId !== 'string' || initialStateId.trim() === '') {
    throw new Error(
      `Work item type "${typeId}" must declare a non-empty \`initialState\``
    )
  }
  if (!stateIds.has(initialStateId)) {
    throw new Error(
      `Work item type "${typeId}" \`initialState\` "${initialStateId}" is not present in \`states\``
    )
  }

  if (!Array.isArray(type.transitions)) {
    throw new TypeError(
      `Work item type "${typeId}" must declare a \`transitions\` array`
    )
  }

  const actionIds = new Set()
  for (const transition of type.transitions) {
    if (!transition || typeof transition !== 'object') {
      throw new Error(
        `Work item type "${typeId}" has a transition that is not an object`
      )
    }
    if (
      typeof transition.actionId !== 'string' ||
      transition.actionId.trim() === ''
    ) {
      throw new Error(
        `Work item type "${typeId}" has a transition with a missing or non-string \`actionId\``
      )
    }
    if (
      typeof transition.fromStateId !== 'string' ||
      transition.fromStateId.trim() === ''
    ) {
      throw new Error(
        `Work item type "${typeId}" transition "${transition.actionId}" must declare a non-empty \`fromStateId\``
      )
    }
    if (
      typeof transition.toStateId !== 'string' ||
      transition.toStateId.trim() === ''
    ) {
      throw new Error(
        `Work item type "${typeId}" transition "${transition.actionId}" must declare a non-empty \`toStateId\``
      )
    }
    if (!stateIds.has(transition.fromStateId)) {
      throw new Error(
        `Work item type "${typeId}" transition "${transition.actionId}" references unknown \`fromStateId\` "${transition.fromStateId}"`
      )
    }
    if (!stateIds.has(transition.toStateId)) {
      throw new Error(
        `Work item type "${typeId}" transition "${transition.actionId}" references unknown \`toStateId\` "${transition.toStateId}"`
      )
    }
    if (actionIds.has(transition.actionId)) {
      throw new Error(
        `Work item type "${typeId}" has duplicate transition \`actionId\` "${transition.actionId}"`
      )
    }
    actionIds.add(transition.actionId)
  }

  assertValidStandardLifecycle(type)

  // RA-410. A type no longer declares `getTasksForState`. The member was
  // removed from the contract along with the tasks feature, so requiring it
  // here would reject every module at boot.
}

const STANDARD_LIFECYCLE_BACKEND_STEPS = [
  'dulyMake',
  'recordDecision',
  'confirmContact'
]

const STANDARD_LIFECYCLE_BANNER_OUTCOMES = ['approved', 'rejected']

// RA-782. A mistyped `paymentDate: 'false'` would otherwise read as true and
// ask an uncharged type for a date management-be refuses. RA-812: the same
// for the approval redirect, the refusal's cleared date and the request
// presentation.
const STANDARD_LIFECYCLE_FLAGS = [
  'paymentDate',
  'confirmContactAfterApproval',
  'clearDateOnRefusal',
  'requestPresentation'
]

/**
 * RA-495. A type opting into the shared Standard-lifecycle pages
 * (`standardLifecycle`, see `standard-lifecycle/lifecycle.js`) must say where
 * its payment details live, and any backend call it declares must be one.
 * Checked at boot because a missing hook would otherwise render "Not
 * provided" on every Duly make page, and a bad call fail only on submit.
 * RA-782: a type with no payment date (`paymentDate: false`) has no payment
 * details to read, so it need not say where they live.
 */
function assertValidStandardLifecycle(type) {
  const lifecycle = type.standardLifecycle
  if (lifecycle == null) {
    return
  }
  assertStandardLifecycleFlags(type.id, lifecycle)
  assertPaymentDetailsReader(type.id, lifecycle)
  assertStandardLifecycleBackend(type.id, lifecycle.backend)
  assertBannerCopy(
    type.id,
    'contactConfirmedBanners',
    lifecycle.contactConfirmedBanners
  )
  assertBannerCopy(
    type.id,
    'pendingContactBanners',
    lifecycle.pendingContactBanners
  )
}

function assertStandardLifecycleFlags(typeId, lifecycle) {
  for (const flag of STANDARD_LIFECYCLE_FLAGS) {
    const value = lifecycle[flag]
    if (value !== undefined && typeof value !== 'boolean') {
      throw new TypeError(
        `Work item type "${typeId}" \`standardLifecycle.${flag}\` must be a boolean`
      )
    }
  }
}

function assertPaymentDetailsReader(typeId, lifecycle) {
  const reader = lifecycle.readPaymentDetails
  const required = lifecycle.paymentDate !== false
  if (typeof reader === 'function' || (!required && reader === undefined)) {
    return
  }
  throw new TypeError(
    `Work item type "${typeId}" \`standardLifecycle.readPaymentDetails\` must be a function`
  )
}

function assertStandardLifecycleBackend(typeId, backend) {
  for (const step of STANDARD_LIFECYCLE_BACKEND_STEPS) {
    const call = backend?.[step]
    if (call !== undefined && typeof call !== 'function') {
      throw new TypeError(
        `Work item type "${typeId}" \`standardLifecycle.backend.${step}\` must be a function`
      )
    }
  }
}

function assertBannerCopy(typeId, option, banners) {
  for (const outcome of STANDARD_LIFECYCLE_BANNER_OUTCOMES) {
    const banner = banners?.[outcome]
    if (banner !== undefined && !isBannerCopy(banner)) {
      throw new TypeError(
        `Work item type "${typeId}" \`standardLifecycle.${option}.${outcome}\` must have a string title and text`
      )
    }
  }
}

function isBannerCopy(banner) {
  return typeof banner?.title === 'string' && typeof banner?.text === 'string'
}
