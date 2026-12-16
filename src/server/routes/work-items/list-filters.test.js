import { CHECKBOX_FILTERS } from './list-filters.js'
import { ROLE_NATION_SCOTLAND } from '#/server/common/helpers/auth/auth-scopes.js'
import {
  checkboxFilterParamNames,
  checkboxFilterRequest,
  checkboxFilterSections,
  readCheckboxFilters
} from './checkbox-filters.js'

const NONE = {
  type: [],
  applicationType: [],
  status: [],
  nation: [],
  material: []
}

describe('#list-filters', () => {
  test('declares the checkbox filters in link and chip order, with their params', () => {
    expect(CHECKBOX_FILTERS.map((d) => d.key)).toEqual(Object.keys(NONE))
    expect(checkboxFilterParamNames(CHECKBOX_FILTERS)).toEqual([
      'typeId',
      'applicationType',
      'status',
      'nation',
      'material'
    ])
  })

  test('section ids and titles match the template data-testids', () => {
    const sections = checkboxFilterSections(CHECKBOX_FILTERS, NONE)
    expect(Object.values(sections).map(({ id, title }) => [id, title])).toEqual(
      [
        ['type', 'Applicant type'],
        ['application-type', 'Application type'],
        ['status', 'Status'],
        ['nation', 'Nation'],
        ['material', 'Material']
      ]
    )
  })

  // RA-863 task 007: the types with no work item type yet (Accreditation,
  // Registration application, Payment of annual registration fee) are not
  // offered. Upgrade tonnage (RA-497) is the tonnage band upgrade type.
  test('Application type offers only the built types, in order', () => {
    const applicationType = CHECKBOX_FILTERS.find(
      (d) => d.key === 'applicationType'
    )
    expect(
      applicationType.options.map(({ value, text }) => [value, text])
    ).toEqual([
      ['re-accreditation', 'Re-accreditation'],
      ['new-ors', 'New ORS'],
      ['update-ors', 'Update ORS'],
      ['withdraw-ors', 'Withdraw ORS'],
      ['tonnage-band-upgrade', 'Upgrade tonnage']
    ])
  })

  test.each([
    'accreditation',
    'registration-application',
    'annual-fee-payment'
  ])('Application type ignores the removed value %s', (value) => {
    expect(
      readCheckboxFilters(
        CHECKBOX_FILTERS,
        { applicationType: [value, 'new-ors'] },
        { filtersApplied: true }
      ).applicationType
    ).toEqual(['new-ors'])
  })

  describe('backend request', () => {
    test('sends empty lists when nothing is ticked', () => {
      expect(checkboxFilterRequest(CHECKBOX_FILTERS, NONE)).toEqual({
        wasteProcessingTypes: [],
        typeIds: [],
        stateIds: [],
        nations: [],
        materials: []
      })
    })

    test.each([
      [['exporter'], ['Exporter']],
      [['re-accreditation'], ['Reprocessor']],
      [['re-accreditation', 'exporter'], []]
    ])(
      'Applicant type %j narrows wasteProcessingTypes to %j',
      (type, expected) => {
        expect(
          checkboxFilterRequest(CHECKBOX_FILTERS, { ...NONE, type })
            .wasteProcessingTypes
        ).toEqual(expected)
      }
    )

    test('Status expands each group to its state ids, de-duplicated', () => {
      expect(
        checkboxFilterRequest(CHECKBOX_FILTERS, {
          ...NONE,
          status: ['updated', 'rejected']
        }).stateIds
      ).toEqual([
        'assessment-in-progress',
        'updated',
        'rejected',
        'rejected-pending-contact'
      ])
    })

    test('Application type sends the union of the ticked options typeIds', () => {
      expect(
        checkboxFilterRequest(CHECKBOX_FILTERS, {
          ...NONE,
          applicationType: [
            're-accreditation',
            'new-ors',
            'update-ors',
            'withdraw-ors',
            'tonnage-band-upgrade'
          ]
        }).typeIds
      ).toEqual([
        're-accreditation',
        'add-new-overseas-site',
        'add-overseas-site',
        'update-overseas-site',
        'withdraw-overseas-site',
        'upgrade-tonnage-band'
      ])
    })

    test('Material sends the backend tokens', () => {
      expect(
        checkboxFilterRequest(CHECKBOX_FILTERS, {
          ...NONE,
          material: ['glass-remelt', 'glass-other', 'wood']
        }).materials
      ).toEqual(['glass', 'wood'])
    })
  })

  describe('Nation default', () => {
    const scotlandUser = { roles: [ROLE_NATION_SCOTLAND] }

    test("a landing defaults to the user's only nation", () => {
      expect(
        readCheckboxFilters(
          CHECKBOX_FILTERS,
          {},
          { user: scotlandUser, filtersApplied: false }
        ).nation
      ).toEqual(['Scotland'])
    })

    test('a submitted form with no nation ticked has no default', () => {
      expect(
        readCheckboxFilters(
          CHECKBOX_FILTERS,
          {},
          { user: scotlandUser, filtersApplied: true }
        ).nation
      ).toEqual([])
    })

    test('a user with no single nation role has no default', () => {
      expect(
        readCheckboxFilters(
          CHECKBOX_FILTERS,
          {},
          { user: { roles: [] }, filtersApplied: false }
        ).nation
      ).toEqual([])
    })
  })
})
