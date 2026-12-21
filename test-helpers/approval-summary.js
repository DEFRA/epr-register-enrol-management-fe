/**
 * RA-932 section 4. Reads the Application approval section
 * (`standard-lifecycle/approval-summary.njk`) off a rendered detail page.
 */

const squash = (text) => text.replace(/\s+/g, ' ').trim()

/**
 * The section, or null when the page has none.
 *
 * @returns {{ heading: string, rows: string[][], atTop: boolean } | null}
 *   `rows` as `[label, value]` pairs in page order; `atTop` when its heading
 *   is the first thing in the Application summary column.
 */
export function approvalSection($) {
  const list = $('[data-testid="approval-summary"]')
  if (list.length === 0) {
    return null
  }
  const heading = $('[data-testid="approval-summary-heading"]')
  return {
    heading: squash(heading.text()),
    rows: list
      .find('.govuk-summary-list__row')
      .map((_, row) => [
        [
          squash($(row).find('.govuk-summary-list__key').text()),
          squash($(row).find('.govuk-summary-list__value').text())
        ]
      ])
      .get(),
    atTop: heading.prevAll().length === 0
  }
}
