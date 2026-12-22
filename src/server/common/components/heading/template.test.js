import { renderComponent } from '#/test-helpers/component-helpers.js'

describe('Heading Component', () => {
  let $heading

  describe('With caption', () => {
    beforeEach(() => {
      $heading = renderComponent('heading', {
        text: 'Services',
        caption: 'A page showing available services'
      })
    })

    test('Should render app heading component', () => {
      expect($heading('[data-testid="app-heading"]')).toHaveLength(1)
    })

    test('Should contain expected heading', () => {
      expect($heading('[data-testid="app-heading-title"]').text().trim()).toBe(
        'Services'
      )
    })

    test('Should have expected heading caption', () => {
      expect(
        $heading('[data-testid="app-heading-caption"]').text().trim()
      ).toBe('A page showing available services')
    })

    test('Should not render a secondary caption when none is given', () => {
      expect(
        $heading('[data-testid="app-heading-secondary-caption"]')
      ).toHaveLength(0)
    })
  })

  // RA-936 (B1): a second caption line, e.g. the submission reference under
  // the application reference on the action pages.
  describe('With a secondary caption', () => {
    beforeEach(() => {
      $heading = renderComponent('heading', {
        text: 'Duly make the application',
        caption: 'Application reference IYC-ORS-2026-00001',
        secondaryCaption: 'Submission reference SUB-2026-0001'
      })
    })

    test('Should render it as the next caption line, in the same style', () => {
      const $secondary = $heading(
        '[data-testid="app-heading-secondary-caption"]'
      )
      expect($secondary.text().trim()).toBe(
        'Submission reference SUB-2026-0001'
      )
      expect($secondary.hasClass('govuk-caption-m')).toBe(true)
      expect($secondary.prev().attr('data-testid')).toBe('app-heading-caption')
    })

    // RA-936 (B2): a small gap so the two reference lines don't look cramped.
    test('Should sit a small gap below the first caption line', () => {
      expect(
        $heading('[data-testid="app-heading-secondary-caption"]').hasClass(
          'govuk-!-margin-top-1'
        )
      ).toBe(true)
    })

    test('Should leave the first caption line unspaced', () => {
      expect(
        $heading('[data-testid="app-heading-caption"]').attr('class')
      ).toBe('govuk-caption-m')
    })
  })
})
