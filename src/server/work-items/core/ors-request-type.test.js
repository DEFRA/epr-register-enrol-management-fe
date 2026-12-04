import { describeOrsRequestType } from './ors-request-type.js'

describe('describeOrsRequestType', () => {
  test('an explicitly selected site is an approved ORS', () => {
    expect(describeOrsRequestType('New', { site: { selected: true } })).toBe(
      'New approved ORS'
    )
  })

  test.each([
    ['selected false', { site: { selected: false } }],
    ['no selected flag', { site: {} }],
    ['no site', {}],
    ['no payload', undefined]
  ])('%s is a registered ORS', (_name, payload) => {
    expect(describeOrsRequestType('Update', payload)).toBe(
      'Update registered ORS'
    )
  })
})
