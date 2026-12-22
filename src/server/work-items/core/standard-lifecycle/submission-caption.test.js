import {
  submissionReferenceCaption,
  submissionReferenceOf
} from './submission-caption.js'

describe('submissionReferenceOf (RA-936)', () => {
  test('reads the work item submission reference', () => {
    expect(
      submissionReferenceOf({
        payload: { submissionReference: 'SUB-2026-0001' }
      })
    ).toBe('SUB-2026-0001')
  })

  test.each([
    ['no submission reference', { payload: {} }],
    ['no payload', {}],
    ['no work item', null]
  ])('is null for %s', (_label, workItem) => {
    expect(submissionReferenceOf(workItem)).toBeNull()
  })
})

describe('submissionReferenceCaption (RA-936 B1)', () => {
  test('captions the work item submission reference', () => {
    expect(
      submissionReferenceCaption({
        payload: { submissionReference: 'SUB-2026-0001' }
      })
    ).toBe('Submission reference SUB-2026-0001')
  })

  test.each([
    ['no submission reference', { payload: {} }],
    ['an empty submission reference', { payload: { submissionReference: '' } }],
    ['no payload', {}],
    ['no work item', null]
  ])('is null for %s', (_label, workItem) => {
    expect(submissionReferenceCaption(workItem)).toBeNull()
  })
})
