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

// RA-812. A mistyped `clearDateOnRefusal: 'false'` would otherwise read as
// true: the same for (RA-932) the Application approval section.
const STANDARD_LIFECYCLE_FLAGS = ['clearDateOnRefusal', 'approvalSummary']

/**
 * RA-495. A type opting into the shared Standard-lifecycle pages
 * (`standardLifecycle`, see `standard-lifecycle/lifecycle.js`) that says
 * where its payment details live must give a function, and any backend call
 * it declares must be one. Checked at boot because a bad hook would otherwise
 * fail only when a page renders or submits. RA-659: a type that is never
 * charged (an ORS update) has no payment details to read, so it need not say
 * where they live. Whether a work item takes a payment date follows its
 * charge, not a type flag, so the retired `paymentDate` flag is refused
 * rather than silently ignored. RA-893: likewise the retired
 * `relatedWorkItems` opt-in, as the Duly make page lists no related work
 * items.
 */
function assertValidStandardLifecycle(type) {
  const lifecycle = type.standardLifecycle
  if (lifecycle == null) {
    return
  }
  assertNoPaymentDateFlag(type.id, lifecycle)
  assertNoRelatedWorkItemsFlag(type.id, lifecycle)
  assertNoRequestPresentationFlag(type.id, lifecycle)
  assertNoConfirmContactAfterApprovalFlag(type.id, lifecycle)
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

function assertNoPaymentDateFlag(typeId, lifecycle) {
  if (Object.hasOwn(lifecycle, 'paymentDate')) {
    throw new TypeError(
      `Work item type "${typeId}" \`standardLifecycle.paymentDate\` is no longer supported: the payment date follows the charge`
    )
  }
}

function assertNoRelatedWorkItemsFlag(typeId, lifecycle) {
  if (Object.hasOwn(lifecycle, 'relatedWorkItems')) {
    throw new TypeError(
      `Work item type "${typeId}" \`standardLifecycle.relatedWorkItems\` is no longer supported: the Duly make page lists no related work items`
    )
  }
}

// RA-932 section 4. The Application approval section is opted into by
// `approvalSummary`; the retired `requestPresentation` would be ignored.
function assertNoRequestPresentationFlag(typeId, lifecycle) {
  if (Object.hasOwn(lifecycle, 'requestPresentation')) {
    throw new TypeError(
      `Work item type "${typeId}" \`standardLifecycle.requestPresentation\` is no longer supported: use \`approvalSummary\``
    )
  }
}

// RA-932 section 4. Every approval returns to the detail page, whose Confirm
// applicant contact button is the way on; the retired
// `confirmContactAfterApproval` would be ignored.
function assertNoConfirmContactAfterApprovalFlag(typeId, lifecycle) {
  if (Object.hasOwn(lifecycle, 'confirmContactAfterApproval')) {
    throw new TypeError(
      `Work item type "${typeId}" \`standardLifecycle.confirmContactAfterApproval\` is no longer supported: every approval returns to the detail page`
    )
  }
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
  if (reader === undefined || typeof reader === 'function') {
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
