import { describe, expect, test, beforeEach } from 'vitest'

import { clearWorkItemRegistry, registerWorkItemType } from '../../registry.js'
import { reAccreditationType } from '../../../re-accreditation/module.js'
import { RE_ACCREDITATION_TYPE_ID } from '../../../re-accreditation/type-id.js'
import {
  DECISION_OUTCOMES,
  evaluateLogDecisionEligibility as evaluateStandardLogDecisionEligibility,
  isValidDecisionOutcome,
  targetStateForOutcome as standardTargetStateForOutcome
} from './eligibility.js'

// RA-495. Exercised through re-accreditation, the first type on the shared
// Standard lifecycle.
const SCOPE = Object.freeze({ typeId: RE_ACCREDITATION_TYPE_ID })
const evaluateLogDecisionEligibility = (workItem) =>
  evaluateStandardLogDecisionEligibility(workItem, SCOPE)
const targetStateForOutcome = (outcome) =>
  standardTargetStateForOutcome(outcome, SCOPE)

/**
 * RA-410. The single gate behind BOTH the Log decision CTA's visibility and
 * the decision route's own guard. Tests run against the REAL module
 * declaration, so changing a decision transition's `fromStateId` /
 * `toStateId` in `module.js` moves these with it rather than letting the two
 * drift apart.
 */

function aWorkItem(overrides = {}) {
  return {
    id: 'wi-1',
    typeId: 're-accreditation',
    stateId: 'assessment-in-progress',
    ...overrides
  }
}

describe('evaluateLogDecisionEligibility', () => {
  beforeEach(() => {
    clearWorkItemRegistry()
    registerWorkItemType(reAccreditationType)
  })

  test('allows a decision from assessment-in-progress (the normal path)', () => {
    expect(evaluateLogDecisionEligibility(aWorkItem())).toEqual({
      allowed: true
    })
  })

  test('allows a decision from awaiting-decision (the rescue path)', () => {
    // Items already parked in `awaiting-decision` when RA-410 shipped, and
    // any left there by a mid-hop backend failure, must stay resolvable —
    // nothing else in the new UI offers a button from that state.
    expect(
      evaluateLogDecisionEligibility(
        aWorkItem({ stateId: 'awaiting-decision' })
      )
    ).toEqual({ allowed: true })
  })

  test('does NOT require tasks to be complete', () => {
    // RA-346's gate is gone with the tasks feature. An item carrying a
    // leftover task array from a pre-v12 snapshot must still be decidable.
    expect(
      evaluateLogDecisionEligibility(
        aWorkItem({
          tasks: [{ id: 'record-decision-rationale', status: 'NotStarted' }]
        })
      )
    ).toEqual({ allowed: true })
  })

  test('allows a decision from duly-made (RA-595: the submit starts assessment first)', () => {
    // A frontend-only rule. The backend still refuses `/decision` from
    // `duly-made`; the submit route applies `start-assessment` before it.
    expect(
      evaluateLogDecisionEligibility(aWorkItem({ stateId: 'duly-made' }))
    ).toEqual({ allowed: true })
  })

  test('allows a decision from assessment-started (RA-527 follow-up: a started case still reads Duly made)', () => {
    // management-be v18 takes `submit-for-decision` from the started state
    // and then the decision, as it does from `assessment-in-progress`.
    expect(
      evaluateLogDecisionEligibility(
        aWorkItem({ stateId: 'assessment-started' })
      )
    ).toEqual({ allowed: true })
  })

  // RA-527: an approval awaiting applicant contact is already determined.
  // RA-884: `queried` and `updated` are refused only when their origin
  // (echoing the item's own state on the wire, as here) says so; see below.
  test.each([
    ['submitted'],
    ['queried'],
    ['updated'],
    ['approved-pending-contact']
  ])('refuses a decision from %s', (stateId) => {
    expect(
      evaluateLogDecisionEligibility(
        aWorkItem({ stateId, originStateId: stateId })
      )
    ).toEqual({
      allowed: false,
      reason: 'invalid-transition'
    })
  })

  test.each([['approved'], ['rejected'], ['withdrawn']])(
    'reports terminal-state (not invalid-transition) for an already-closed %s item',
    (stateId) => {
      // The distinction drives which banner the user sees, and they are not
      // interchangeable: "already decided" sends them to look at the
      // outcome, "wrong stage" sends them back to the assessment.
      expect(evaluateLogDecisionEligibility(aWorkItem({ stateId }))).toEqual({
        allowed: false,
        reason: 'terminal-state'
      })
    }
  )

  // RA-884. A queried item can be determined once it is duly made. The
  // backend reports where the open query stands as `originStateId` (the
  // stage it was raised from, or `duly-made` once duly made whilst queried).
  describe('whilst a query is open (queried)', () => {
    test.each([
      ['duly-made'],
      ['assessment-started'],
      ['assessment-in-progress'],
      ['awaiting-decision']
    ])('allows a decision when the origin is %s', (originStateId) => {
      expect(
        evaluateLogDecisionEligibility(
          aWorkItem({ stateId: 'queried', originStateId })
        )
      ).toEqual({ allowed: true })
    })

    test.each([['submitted'], ['queried'], [null], [undefined]])(
      'refuses a decision when the origin is %s (not duly made, or unknown)',
      (originStateId) => {
        expect(
          evaluateLogDecisionEligibility(
            aWorkItem({ stateId: 'queried', originStateId })
          )
        ).toEqual({ allowed: false, reason: 'invalid-transition' })
      }
    )
  })

  // RA-884 (AC19, the reply race). The operator answers while the
  // caseworker is on the decision page, so the submit finds the item in the
  // `updated` waypoint. management-be takes the Continue review hop first
  // when that lands in assessment or awaiting decision, so the route lets
  // the decision through rather than bouncing it.
  describe('after the operator has replied (updated)', () => {
    test.each([['assessment-in-progress'], ['awaiting-decision']])(
      'allows a decision when Continue review would return it to %s',
      (originStateId) => {
        expect(
          evaluateLogDecisionEligibility(
            aWorkItem({ stateId: 'updated', originStateId })
          )
        ).toEqual({ allowed: true })
      }
    )

    test.each([['submitted'], ['duly-made'], ['updated'], [undefined]])(
      'refuses a decision when the origin is %s',
      (originStateId) => {
        // `submitted` still needs duly making; management-be refuses
        // `duly-made` (it never decides from there, and the start-assessment
        // hop cannot run from `updated`); `updated` is the unresolvable echo.
        expect(
          evaluateLogDecisionEligibility(
            aWorkItem({ stateId: 'updated', originStateId })
          )
        ).toEqual({ allowed: false, reason: 'invalid-transition' })
      }
    )
  })

  test('refuses a work item of a different type', () => {
    expect(
      evaluateLogDecisionEligibility(aWorkItem({ typeId: 'something-else' }))
    ).toEqual({ allowed: false, reason: 'wrong-type' })
  })

  test('refuses a work item with no state', () => {
    expect(
      evaluateLogDecisionEligibility(aWorkItem({ stateId: undefined }))
    ).toEqual({ allowed: false, reason: 'invalid-work-item' })
  })

  test('fails CLOSED and distinctly when the type is not registered', () => {
    clearWorkItemRegistry()
    expect(evaluateLogDecisionEligibility(aWorkItem())).toEqual({
      allowed: false,
      reason: 'type-not-registered'
    })
  })

  test('is evaluated against the RAW backend DTO, not a decorated view model', () => {
    // The detail controller passes `source` and the route passes the
    // untouched `getWorkItem` result. A DTO carrying only the wire fields
    // must be enough — if this ever needed a derived flag, the CTA and the
    // route would silently disagree.
    expect(
      evaluateLogDecisionEligibility({
        typeId: 're-accreditation',
        stateId: 'assessment-in-progress'
      })
    ).toEqual({ allowed: true })
  })
})

describe('isValidDecisionOutcome', () => {
  test.each([['approved'], ['rejected']])('accepts %s', (outcome) => {
    expect(isValidDecisionOutcome(outcome)).toBe(true)
  })

  test.each([
    ['refused'],
    ['approve'],
    ['reject'],
    ['Approved'],
    [''],
    [null],
    [undefined],
    [42]
  ])('rejects %s', (outcome) => {
    expect(isValidDecisionOutcome(outcome)).toBe(false)
  })

  test('rejects inherited Object properties', () => {
    // Guards the `Object.hasOwn` in the implementation: a plain `in` check
    // would accept `toString` / `constructor` and post them to the backend.
    expect(isValidDecisionOutcome('toString')).toBe(false)
    expect(isValidDecisionOutcome('constructor')).toBe(false)
  })
})

describe('targetStateForOutcome', () => {
  beforeEach(() => {
    clearWorkItemRegistry()
    registerWorkItemType(reAccreditationType)
  })

  // RA-527: step 1 of an approval, not yet the terminal 'approved'.
  test('approved lands on the approved-pending-contact state', () => {
    expect(targetStateForOutcome('approved')).toBe('approved-pending-contact')
  })

  test('rejected lands on step 1 of a refusal — NOT a "refused" state', () => {
    // RA-527: a refusal is two steps; step 1 lands in rejected-pending-contact.
    // "Refused" is a label change only: the state ids are unchanged.
    expect(targetStateForOutcome('rejected')).toBe('rejected-pending-contact')
  })

  test('returns null for an invalid outcome', () => {
    expect(targetStateForOutcome('refused')).toBeNull()
  })
})

describe('DECISION_OUTCOMES', () => {
  test('maps the two wire values onto the step 1 transition ids', () => {
    expect(DECISION_OUTCOMES).toEqual({
      approved: 'make-determination-approved',
      rejected: 'make-determination-rejected'
    })
  })

  test('is frozen so a caller cannot widen the accepted set', () => {
    expect(Object.isFrozen(DECISION_OUTCOMES)).toBe(true)
  })
})
