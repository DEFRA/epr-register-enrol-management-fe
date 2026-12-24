import { describe, expect, test } from 'vitest'

import { buildActionHint } from './standard-lifecycle-view-model.js'

describe('#buildActionHint', () => {
  test.each([
    [
      'awaiting applicant contact',
      { isPendingContact: true },
      'Further action needed'
    ],
    ['Duly make on offer', { canDulyMake: true }, 'Duly make or query'],
    [
      'Make Determination on offer',
      { canLogDecision: true },
      'Make determination or query'
    ],
    [
      'Continue review on offer',
      { canContinueReview: true },
      'Make determination or query'
    ],
    [
      'Duly make and Continue review both on offer',
      { canDulyMake: true, canContinueReview: true },
      'Duly make or query'
    ],
    ['no lifecycle step on offer', {}, null],
    [
      'closed, whatever the flags say',
      { isReadOnlyState: true, isPendingContact: true, canDulyMake: true },
      null
    ]
  ])('%s', (_state, workItem, expected) => {
    expect(buildActionHint(workItem)).toBe(expected)
  })

  test('awaiting contact wins over any CTA flag', () => {
    expect(
      buildActionHint({
        isPendingContact: true,
        canDulyMake: true,
        canLogDecision: true
      })
    ).toBe('Further action needed')
  })
})
