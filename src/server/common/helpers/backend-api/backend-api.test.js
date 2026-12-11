import { afterEach, describe, expect, test, vi } from 'vitest'

import { config } from '#/config/config.js'
import {
  addWorkItemNote,
  applyWorkItemAction,
  assertSafeHeaderValue,
  assignWorkItem,
  changePaymentDateReAccreditation,
  changeValidFromWorkItem,
  confirmWorkItemApplicantContact,
  continueReviewReAccreditation,
  createWorkItem,
  dulyMakeWorkItem,
  getDulyMakeDetails,
  extendWorkItemSla,
  getBackendHealth,
  getAccreditationSummary,
  getRelatedWorkItems,
  getSubmissionReferences,
  getWorkItem,
  getWorkItems,
  continueReviewWorkItem,
  raiseWorkItemQuery,
  recordWorkItemDecision,
  unassignWorkItem,
  updateRecyclingOperations
} from './backend-api.js'

describe('#getBackendHealth', () => {
  test('Returns ok=true with status and body when backend responds', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('Healthy\n')
    })

    const result = await getBackendHealth({
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/health',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    )
    expect(result).toEqual({ ok: true, status: 200, body: 'Healthy' })
  })

  test('Returns ok=false with error message when fetch throws', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

    const result = await getBackendHealth({
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({ ok: false, error: 'ECONNREFUSED' })
  })

  test('Returns ok=false with timeout message when request aborts', async () => {
    const abortError = new Error('aborted')
    abortError.name = 'AbortError'
    const fetchImpl = vi.fn().mockRejectedValue(abortError)

    const result = await getBackendHealth({
      baseUrl: 'http://backend:8085',
      timeoutMs: 1,
      fetchImpl
    })

    expect(result).toEqual({ ok: false, error: 'Request timed out' })
  })

  test('Returns ok=false with status when backend responds with error status', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      text: () => Promise.resolve('Unhealthy')
    })

    const result = await getBackendHealth({
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({ ok: false, status: 503, body: 'Unhealthy' })
  })
})

describe('#getWorkItems', () => {
  test('Returns ok=true with the parsed list when the backend responds', async () => {
    const items = [
      {
        id: '11111111-1111-1111-1111-111111111111',
        typeId: 're-accreditation',
        stateId: 'submitted',
        submittedAt: '2026-04-27T10:00:00Z',
        submittedBy: 'frontend',
        payload: {}
      }
    ]
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items, totalCount: 1, page: 1, pageSize: 20 })
    })

    const result = await getWorkItems({
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        headers: expect.objectContaining({
          accept: 'application/json',
          'x-cdp-client-id': expect.any(String)
        })
      })
    )
    expect(result).toEqual({
      ok: true,
      items,
      totalCount: 1,
      page: 1,
      pageSize: 20
    })
  })

  test('Encodes filters, search and pagination as query string parameters', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items: [], totalCount: 0, page: 2, pageSize: 5 })
    })

    await getWorkItems({
      typeIds: ['re-accreditation', 'other'],
      stateIds: ['submitted'],
      search: '  acme  ',
      page: 2,
      pageSize: 5,
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const calledUrl = fetchImpl.mock.calls[0][0]
    expect(calledUrl).toContain('typeId=re-accreditation')
    expect(calledUrl).toContain('typeId=other')
    expect(calledUrl).toContain('stateId=submitted')
    expect(calledUrl).toContain('search=acme')
    expect(calledUrl).toContain('page=2')
    expect(calledUrl).toContain('pageSize=5')
  })

  // RA-324 phase-2. New list filters: repeated material tokens, server-side
  // sort, and the combined organisation search.
  test('Encodes material, sort and organisation query params', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ items: [], totalCount: 0 })
    })

    await getWorkItems({
      materials: ['plastic', 'glass'],
      sort: 'due-date',
      organisation: '  Acme  ',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const calledUrl = fetchImpl.mock.calls[0][0]
    expect(calledUrl).toContain('material=plastic')
    expect(calledUrl).toContain('material=glass')
    expect(calledUrl).toContain('sort=due-date')
    // Trimmed and URL-encoded.
    expect(calledUrl).toContain('organisation=Acme')
  })

  test('Returns ok=false with status when the backend responds with an error', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: () => Promise.resolve({})
    })

    const result = await getWorkItems({
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      status: 503,
      error: 'Backend returned 503'
    })
  })

  test('Returns ok=false when fetch throws', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

    const result = await getWorkItems({
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({ ok: false, error: 'ECONNREFUSED' })
  })

  test('Returns ok=false with timeout error when request aborts', async () => {
    const abortError = new Error('aborted')
    abortError.name = 'AbortError'
    const fetchImpl = vi.fn().mockRejectedValue(abortError)

    const result = await getWorkItems({
      baseUrl: 'http://backend:8085',
      timeoutMs: 1,
      fetchImpl
    })

    expect(result).toEqual({ ok: false, error: 'Request timed out' })
  })

  test('Coerces non-array response bodies to an empty list', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ unexpected: 'shape' })
    })

    const result = await getWorkItems({
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: true,
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: 0
    })
  })

  test('Appends multiple nation values as repeated query string params', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 20 })
    })

    await getWorkItems({
      nations: ['England', 'Scotland'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const calledUrl = fetchImpl.mock.calls[0][0]
    expect(calledUrl).toContain('nation=England')
    expect(calledUrl).toContain('nation=Scotland')
  })

  test('Omits the nation param when nations is empty', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 20 })
    })

    await getWorkItems({
      nations: [],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const calledUrl = fetchImpl.mock.calls[0][0]
    expect(calledUrl).not.toContain('nation=')
  })

  // RA-412. Mirrors the nation param tests above.
  test('Appends wasteProcessingType as a repeated query string param', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 20 })
    })

    await getWorkItems({
      wasteProcessingTypes: ['Exporter'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const calledUrl = fetchImpl.mock.calls[0][0]
    expect(calledUrl).toContain('wasteProcessingType=Exporter')
  })

  // RA-863. The frontend no longer filters by category, so it never sends one.
  test('Never sends a category param', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 20 })
    })

    await getWorkItems({
      typeIds: ['re-accreditation'],
      categories: ['in-year-change'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const calledUrl = new URL(fetchImpl.mock.calls[0][0])
    expect(calledUrl.searchParams.getAll('typeId')).toEqual([
      're-accreditation'
    ])
    expect(calledUrl.searchParams.has('category')).toBe(false)
  })

  test('Omits the wasteProcessingType param when wasteProcessingTypes is empty', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 20 })
    })

    await getWorkItems({
      wasteProcessingTypes: [],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const calledUrl = fetchImpl.mock.calls[0][0]
    expect(calledUrl).not.toContain('wasteProcessingType=')
  })

  test('Appends includeArchived=true when includeArchived is true', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 20 })
    })

    await getWorkItems({
      includeArchived: true,
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const calledUrl = fetchImpl.mock.calls[0][0]
    expect(calledUrl).toContain('includeArchived=true')
  })

  test('Omits includeArchived param when includeArchived is false or absent', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 20 })
    })

    await getWorkItems({
      includeArchived: false,
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const calledUrl = fetchImpl.mock.calls[0][0]
    expect(calledUrl).not.toContain('includeArchived')
  })

  // RA-863. The Submission reference filter: sent once when given, never
  // when absent or blank.
  test.each([
    ['SUB-2026-0012', ['SUB-2026-0012']],
    [undefined, []],
    ['', []],
    ['   ', []]
  ])(
    'Sends submissionReference %j as %j',
    async (submissionReference, expected) => {
      const fetchImpl = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 20 })
      })

      await getWorkItems({
        submissionReference,
        typeIds: ['add-overseas-site'],
        baseUrl: 'http://backend:8085',
        timeoutMs: 1000,
        fetchImpl
      })

      const params = new URL(fetchImpl.mock.calls[0][0]).searchParams
      expect(params.getAll('submissionReference')).toEqual(expected)
      expect(params.getAll('typeId')).toEqual(['add-overseas-site'])
    }
  )
})

describe('#applyWorkItemAction', () => {
  test('POSTs to the action endpoint and returns the updated work item', async () => {
    const workItem = { id: 'abc', stateId: 'approved' }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await applyWorkItemAction({
      workItemId: 'abc',
      actionId: 'approve',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/abc/actions/approve',
      expect.objectContaining({ method: 'POST' })
    )
    expect(result).toEqual({ ok: true, workItem })
  })

  test('Returns ok=false with status when no JSON body is available', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.reject(new Error('not json'))
    })

    const result = await applyWorkItemAction({
      workItemId: 'abc',
      actionId: 'approve',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({ ok: false, status: 500, problem: undefined })
  })

  test('Returns transport error when fetch throws', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

    const result = await applyWorkItemAction({
      workItemId: 'abc',
      actionId: 'approve',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({ ok: false, error: 'ECONNREFUSED' })
  })
})

describe('#getWorkItem', () => {
  test('GETs the single-item endpoint and returns the work item', async () => {
    const workItem = {
      id: 'abc',
      typeId: 're-accreditation',
      stateId: 'submitted',
      templateVersion: 'v1',
      tasks: [],
      availableActions: []
    }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await getWorkItem({
      workItemId: 'abc',
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/abc',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        headers: expect.objectContaining({
          accept: 'application/json',
          'x-cdp-client-id': expect.any(String)
        })
      })
    )
    expect(result).toEqual({ ok: true, workItem })
  })

  test('Returns ok=false with status=404 when the work item does not exist', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: () => Promise.resolve({})
    })

    const result = await getWorkItem({
      workItemId: 'missing',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({ ok: false, status: 404 })
  })

  test('Returns ok=false with status and message on other 5xx', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: () => Promise.resolve({})
    })

    const result = await getWorkItem({
      workItemId: 'abc',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      status: 503,
      error: 'Backend returned 503'
    })
  })

  test('Returns transport error when fetch throws', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

    const result = await getWorkItem({
      workItemId: 'abc',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({ ok: false, error: 'ECONNREFUSED' })
  })

  test('URL-encodes the work item id', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({})
    })

    await getWorkItem({
      workItemId: 'a/b c',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl.mock.calls[0][0]).toBe(
      'http://backend:8085/work-items/a%2Fb%20c'
    )
  })
})

describe('#getAccreditationSummary (RA-769)', () => {
  const options = {
    workItemId: 'a/b c',
    baseUrl: 'http://backend:8085/',
    timeoutMs: 1000
  }

  function respond(status, body = {}) {
    return vi.fn().mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body)
    })
  }

  test('GETs the work item accreditation-summary endpoint and returns the accreditation and its start date', async () => {
    const accreditation = { accreditationNumber: 'A26ER5003240164GR' }
    const fetchImpl = respond(200, {
      accreditation,
      accreditationStartDate: '2026-01-01'
    })

    const result = await getAccreditationSummary({ ...options, fetchImpl })

    expect(fetchImpl.mock.calls[0][0]).toBe(
      'http://backend:8085/work-items/a%2Fb%20c/accreditation-summary'
    )
    expect(result).toEqual({
      ok: true,
      accreditation,
      accreditationStartDate: '2026-01-01'
    })
  })

  test('answers a bare 404 when there is no accreditation to show', async () => {
    const result = await getAccreditationSummary({
      ...options,
      fetchImpl: respond(404)
    })

    expect(result).toEqual({ ok: false, status: 404 })
  })

  test('answers the status and an error on a failed read', async () => {
    const result = await getAccreditationSummary({
      ...options,
      fetchImpl: respond(503)
    })

    expect(result).toEqual({
      ok: false,
      status: 503,
      error: 'Backend returned 503'
    })
  })

  test.each([[{}], [null], [{ accreditation: 'nope' }]])(
    'treats %j as an unusable summary',
    async (body) => {
      const result = await getAccreditationSummary({
        ...options,
        fetchImpl: respond(200, body)
      })

      expect(result.ok).toBe(false)
      expect(result.error).toBeDefined()
      expect(result.unusable).toBe(true)
    }
  )

  test('answers a transport error when fetch throws', async () => {
    const result = await getAccreditationSummary({
      ...options,
      fetchImpl: vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))
    })

    expect(result).toEqual({ ok: false, error: 'ECONNREFUSED' })
    expect(result.unusable).toBeUndefined()
  })
})

describe('#getRelatedWorkItems (RA-770)', () => {
  const options = {
    workItemId: 'a/b c',
    baseUrl: 'http://backend:8085/',
    timeoutMs: 1000
  }

  function respond(status, body = {}) {
    return vi.fn().mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body)
    })
  }

  test('GETs the page of related work items and returns the body', async () => {
    const body = {
      totalCount: 12,
      page: 2,
      pageSize: 10,
      items: [{ id: 'wi-11' }]
    }
    const fetchImpl = respond(200, body)

    const result = await getRelatedWorkItems({ ...options, page: 2, fetchImpl })

    expect(fetchImpl.mock.calls[0][0]).toBe(
      'http://backend:8085/work-items/a%2Fb%20c/related-work-items?page=2'
    )
    expect(result).toEqual({ ok: true, related: body })
  })

  test('answers the status and an error on a failed read', async () => {
    const result = await getRelatedWorkItems({
      ...options,
      page: 1,
      fetchImpl: respond(404)
    })

    expect(result).toEqual({
      ok: false,
      status: 404,
      error: 'Backend returned 404'
    })
  })

  const page = { totalCount: 1, page: 1, pageSize: 10, items: [] }
  test.each([
    [{}],
    [null],
    [{ ...page, items: 'nope' }],
    [{ ...page, totalCount: undefined }],
    [{ ...page, page: 0 }],
    [{ ...page, pageSize: 0 }],
    [{ ...page, pageSize: 2.5 }]
  ])('treats %j as unusable', async (body) => {
    const result = await getRelatedWorkItems({
      ...options,
      page: 1,
      fetchImpl: respond(200, body)
    })

    expect(result.ok).toBe(false)
    expect(result.unusable).toBe(true)
  })

  test('answers a transport error when fetch throws', async () => {
    const result = await getRelatedWorkItems({
      ...options,
      page: 1,
      fetchImpl: vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))
    })

    expect(result).toEqual({ ok: false, error: 'ECONNREFUSED' })
  })
})

describe('#getSubmissionReferences (RA-863)', () => {
  const options = { baseUrl: 'http://backend:8085/', timeoutMs: 1000 }

  function respond(status, body = {}) {
    return vi.fn().mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body)
    })
  }

  test('GETs the submission references and returns them in the backend order', async () => {
    const fetchImpl = respond(200, {
      submissionReferences: ['SUB-2026-0012', 'SUB-2026-0011', 'SUB-2025-0420']
    })

    const result = await getSubmissionReferences({ ...options, fetchImpl })

    expect(fetchImpl.mock.calls[0][0]).toBe(
      'http://backend:8085/work-items/submission-references'
    )
    expect(result).toEqual({
      ok: true,
      submissionReferences: ['SUB-2026-0012', 'SUB-2026-0011', 'SUB-2025-0420']
    })
  })

  test("sends the signed-in user's identity headers", async () => {
    const fetchImpl = respond(200, { submissionReferences: [] })

    await getSubmissionReferences({
      ...options,
      fetchImpl,
      user: { id: 'user-1', displayName: 'Alice' }
    })

    expect(fetchImpl.mock.calls[0][1].headers['x-cdp-user-id']).toBe('user-1')
  })

  test('answers the status and an error on a failed read', async () => {
    const result = await getSubmissionReferences({
      ...options,
      fetchImpl: respond(500)
    })

    expect(result).toEqual({
      ok: false,
      status: 500,
      error: 'Backend returned 500'
    })
  })

  test.each([
    [{}],
    [null],
    [{ submissionReferences: 'SUB-2026-0001' }],
    [{ submissionReferences: ['SUB-2026-0001', 42] }]
  ])('treats %j as unusable', async (body) => {
    const result = await getSubmissionReferences({
      ...options,
      fetchImpl: respond(200, body)
    })

    expect(result).toEqual({
      ok: false,
      unusable: true,
      error: 'Backend returned unusable submission references'
    })
  })

  test('answers a transport error when fetch throws', async () => {
    const result = await getSubmissionReferences({
      ...options,
      fetchImpl: vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))
    })

    expect(result).toEqual({ ok: false, error: 'ECONNREFUSED' })
  })
})

describe('#getWorkItems user identity headers', () => {
  test('Forwards x-cdp-user-id and name, but not roles, when a user is supplied', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 20 })
    })

    await getWorkItems({
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl,
      user: { id: 'u-1', name: 'Alice', roles: ['standard', 'assign'] }
    })

    const headers = fetchImpl.mock.calls[0][1].headers
    expect(headers['x-cdp-user-id']).toBe('u-1')
    expect(headers['x-cdp-user-name']).toBe('Alice')
    expect(headers['x-cdp-user-roles']).toBeUndefined()
  })

  test('Encodes assigneeId and unassigned filters into the query string', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 20 })
    })

    await getWorkItems({
      assigneeId: 'u-9',
      unassigned: true,
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const url = fetchImpl.mock.calls[0][0]
    expect(url).toContain('assigneeId=u-9')
    expect(url).toContain('unassigned=true')
  })
})

describe('#assignWorkItem', () => {
  test('POSTs the assignee body to the assign endpoint with user headers', async () => {
    const workItem = { id: 'abc', assignedToId: 'u-2', assignedToName: 'Bob' }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await assignWorkItem({
      workItemId: 'abc',
      assigneeId: 'u-2',
      assigneeName: 'Bob',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl,
      user: { id: 'u-1', name: 'Alice', roles: ['assign'] }
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/abc/assign',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ assigneeId: 'u-2', assigneeName: 'Bob' }),
        headers: expect.objectContaining({
          'content-type': 'application/json',
          'x-cdp-user-id': 'u-1'
        })
      })
    )
    expect(
      fetchImpl.mock.calls[0][1].headers['x-cdp-user-roles']
    ).toBeUndefined()
    expect(result).toEqual({ ok: true, workItem })
  })

  test('Surfaces a 403 with status so the service can map to not-authorized', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: () => Promise.resolve({ detail: 'Forbidden' })
    })

    const result = await assignWorkItem({
      workItemId: 'abc',
      assigneeId: 'u-2',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      status: 403,
      problem: { detail: 'Forbidden' }
    })
  })
})

describe('#unassignWorkItem', () => {
  test('POSTs to the unassign endpoint and returns the cleared work item', async () => {
    const workItem = { id: 'abc', assignedToId: null }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await unassignWorkItem({
      workItemId: 'abc',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl,
      user: { id: 'u-1', roles: ['assign'] }
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/abc/unassign',
      expect.objectContaining({ method: 'POST' })
    )
    expect(result).toEqual({ ok: true, workItem })
  })
})

describe('#addWorkItemNote', () => {
  test('POSTs the note text body to the notes endpoint with user headers', async () => {
    const workItem = {
      id: 'abc',
      notes: [
        {
          id: 'n-1',
          text: 'hello',
          createdAt: '2026-04-27T12:00:00Z',
          createdBy: 'u-1',
          createdByName: 'Alice'
        }
      ]
    }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await addWorkItemNote({
      workItemId: 'abc',
      text: 'hello',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl,
      user: { id: 'u-1', name: 'Alice' }
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/abc/notes',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ text: 'hello' }),
        headers: expect.objectContaining({
          'content-type': 'application/json',
          'x-cdp-user-id': 'u-1',
          'x-cdp-user-name': 'Alice'
        })
      })
    )
    expect(result).toEqual({ ok: true, workItem })
  })

  test('Surfaces a 400 with the problem detail so callers can render the engine reason', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ detail: 'Note text is required.' })
    })

    const result = await addWorkItemNote({
      workItemId: 'abc',
      text: '',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      status: 400,
      problem: { detail: 'Note text is required.' }
    })
  })
})

describe('#assertSafeHeaderValue (epr-zld)', () => {
  test('Accepts a normal string', () => {
    expect(() => assertSafeHeaderValue('Alice Example')).not.toThrow()
  })

  test('Rejects strings containing CR', () => {
    expect(() => assertSafeHeaderValue('Alice\rX-Injected: yes')).toThrow(
      /CR or LF/
    )
  })

  test('Rejects strings containing LF', () => {
    expect(() => assertSafeHeaderValue('Alice\nX-Injected: yes')).toThrow(
      /CR or LF/
    )
  })

  test('Rejects strings containing CRLF', () => {
    expect(() => assertSafeHeaderValue('Alice\r\nX-Injected: yes')).toThrow(
      /CR or LF/
    )
  })

  test('Rejects non-string values', () => {
    expect(() => assertSafeHeaderValue(42)).toThrow(TypeError)
    expect(() => assertSafeHeaderValue(null)).toThrow(TypeError)
    expect(() => assertSafeHeaderValue(undefined)).toThrow(TypeError)
    expect(() => assertSafeHeaderValue(['a', 'b'])).toThrow(TypeError)
    expect(() => assertSafeHeaderValue({})).toThrow(TypeError)
  })
})

describe('#buildHeaders header injection guards (epr-zld)', () => {
  test('Rejects a CR-containing user name before reaching fetch', async () => {
    const fetchImpl = vi.fn()

    const result = await getWorkItems({
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl,
      user: {
        id: 'u-1',
        name: 'Alice\r\nX-Injected: yes',
        roles: ['standard']
      }
    })

    expect(fetchImpl).not.toHaveBeenCalled()
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/CR or LF/)
  })

  test('Rejects a CR-containing user id before reaching fetch', async () => {
    const fetchImpl = vi.fn()

    const result = await getWorkItems({
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl,
      user: { id: 'u-1\rEvil: yes', name: 'Alice', roles: ['standard'] }
    })

    expect(fetchImpl).not.toHaveBeenCalled()
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/CR or LF/)
  })

  test('A clean user passes through and headers are forwarded', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 20 })
    })

    const result = await getWorkItems({
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl,
      user: { id: 'u-1', name: 'Alice', roles: ['standard'] }
    })

    expect(result.ok).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const headers = fetchImpl.mock.calls[0][1].headers
    expect(headers['x-cdp-user-id']).toBe('u-1')
    expect(headers['x-cdp-user-name']).toBe('Alice')
    expect(headers['x-cdp-user-roles']).toBeUndefined()
  })
})

describe('#createWorkItem (RA-127, RA-219)', () => {
  const baseArgs = () => ({
    baseUrl: 'http://backend:8085',
    timeoutMs: 1000,
    typeId: 're-accreditation',
    payload: { organisationName: 'Acme' }
  })

  test('POSTs the envelope as JSON to /work-items and returns the created item on 201', async () => {
    const workItem = { id: 'wi-1', typeId: 're-accreditation' }
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 201,
      json: () => Promise.resolve(workItem)
    })

    const result = await createWorkItem({
      ...baseArgs(),
      user: { id: 'u-1', name: 'Alice', roles: ['standard'] },
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('http://backend:8085/work-items')
    expect(init.method).toBe('POST')
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(init.headers['accept']).toBe('application/json')
    expect(init.headers['content-type']).toBe('application/json')
    expect(init.headers['x-cdp-user-id']).toBe('u-1')
    expect(init.headers['x-cdp-user-roles']).toBeUndefined()
    // RA-219: the BFF never sends an applicationReference; the backend
    // generates it server-side.
    const sentBody = JSON.parse(init.body)
    expect(sentBody).toEqual({
      typeId: 're-accreditation',
      payload: { organisationName: 'Acme' },
      source: null
    })
    expect(sentBody).not.toHaveProperty('applicationReference')
    expect(result).toEqual({ ok: true, workItem })
  })

  test('strips a trailing slash from baseUrl', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 201,
      json: () => Promise.resolve({ id: 'wi-1' })
    })
    await createWorkItem({
      ...baseArgs(),
      baseUrl: 'http://backend:8085/',
      fetchImpl
    })
    expect(fetchImpl.mock.calls[0][0]).toBe('http://backend:8085/work-items')
  })

  test('400 with RFC 7807 problem-details body becomes invalid + fieldErrors', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 400,
      json: () =>
        Promise.resolve({
          title: 'Validation failed',
          detail: 'One or more fields are invalid',
          errors: { applicationReference: ['Required'] }
        })
    })

    const result = await createWorkItem({ ...baseArgs(), fetchImpl })

    expect(result).toEqual({
      ok: false,
      reason: 'invalid',
      status: 400,
      message: 'One or more fields are invalid',
      fieldErrors: { applicationReference: ['Required'] }
    })
  })

  test('400 with an unparseable body becomes invalid with a default message', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 400,
      json: () => Promise.reject(new Error('not json'))
    })

    const result = await createWorkItem({ ...baseArgs(), fetchImpl })

    expect(result).toEqual({
      ok: false,
      reason: 'invalid',
      status: 400,
      message: 'Backend returned 400'
    })
    expect(result.fieldErrors).toBeUndefined()
  })

  test('401 maps to unauthorized', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 401,
      json: () => Promise.resolve({ detail: 'Sign in' })
    })
    const result = await createWorkItem({ ...baseArgs(), fetchImpl })
    expect(result).toEqual({
      ok: false,
      reason: 'unauthorized',
      status: 401,
      message: 'Sign in'
    })
  })

  test('403 maps to forbidden', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 403,
      json: () => Promise.resolve({ title: 'Nope' })
    })
    const result = await createWorkItem({ ...baseArgs(), fetchImpl })
    expect(result).toEqual({
      ok: false,
      reason: 'forbidden',
      status: 403,
      message: 'Nope'
    })
  })

  test('5xx maps to server with the upstream status', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 503,
      json: () => Promise.resolve({ detail: 'Down' })
    })
    const result = await createWorkItem({ ...baseArgs(), fetchImpl })
    expect(result).toEqual({
      ok: false,
      reason: 'server',
      status: 503,
      message: 'Down'
    })
  })

  test('other 4xx maps to server', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 418,
      json: () => Promise.resolve(null)
    })
    const result = await createWorkItem({ ...baseArgs(), fetchImpl })
    expect(result).toEqual({
      ok: false,
      reason: 'server',
      status: 418,
      message: 'Backend returned 418'
    })
  })

  test('AbortError → network with timeout message', async () => {
    const abort = new Error('aborted')
    abort.name = 'AbortError'
    const fetchImpl = vi.fn().mockRejectedValue(abort)
    const result = await createWorkItem({ ...baseArgs(), fetchImpl })
    expect(result).toEqual({
      ok: false,
      reason: 'network',
      message: 'Request timed out'
    })
  })

  test('thrown error → network with the error message', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))
    const result = await createWorkItem({ ...baseArgs(), fetchImpl })
    expect(result).toEqual({
      ok: false,
      reason: 'network',
      message: 'ECONNREFUSED'
    })
  })

  test('omits user-* headers when no user is supplied', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 201,
      json: () => Promise.resolve({ id: 'wi-1' })
    })
    await createWorkItem({ ...baseArgs(), fetchImpl })
    const headers = fetchImpl.mock.calls[0][1].headers
    expect(headers['x-cdp-user-id']).toBeUndefined()
    expect(headers['x-cdp-user-name']).toBeUndefined()
    expect(headers['x-cdp-user-roles']).toBeUndefined()
  })
})

describe('#buildHeaders signing integration', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('attaches x-cdp-auth-* signing headers to outbound requests when BACKEND_API_SHARED_SECRET is set', async () => {
    const realGet = config.get.bind(config)
    vi.spyOn(config, 'get').mockImplementation((key) =>
      key === 'backendApi.sharedSecret'
        ? 'integration-test-secret'
        : realGet(key)
    )

    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 20 })
    })

    await getWorkItems({
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const headers = fetchImpl.mock.calls[0][1].headers
    expect(headers['x-cdp-auth-timestamp']).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/
    )
    expect(headers['x-cdp-auth-nonce']).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(headers['x-cdp-auth-signature']).toBeDefined()
  })
})

describe('#continueReviewReAccreditation (RA-372)', () => {
  test('POSTs to the type-specific continue-review endpoint with no body and returns the work item on 200', async () => {
    const workItem = { id: 'wi-1', stateId: 'assessment-in-progress' }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await continueReviewReAccreditation({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl,
      user: { id: 'u-1', name: 'Alice' }
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/re-accreditation/wi-1/continue-review',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          accept: 'application/json',
          'x-cdp-user-id': 'u-1',
          'x-cdp-user-name': 'Alice'
        })
      })
    )
    // The endpoint takes no body, and sending one would imply the caller
    // gets to choose the target state — which is exactly what the
    // backend's non-caller-invocable transitions forbid.
    const [, requestInit] = fetchImpl.mock.calls[0]
    expect(requestInit.body).toBeUndefined()
    expect(requestInit.headers['content-type']).toBeUndefined()
    expect(result).toEqual({ ok: true, workItem })
  })

  // RA-372. The backend answers a repeat call for an item that has
  // already left `updated` with 200 + `x-idempotent-replay: true`. That
  // MUST read as plain success: it is what a double-clicked button gets,
  // and what the `submitted` origin's duly-made auto-advance produces.
  //
  // This currently holds because the client does not inspect response
  // headers at all, so the test pins the CONTRACT rather than the
  // implementation. If anyone later starts branching on headers, this
  // fails rather than quietly turning a benign replay into an error
  // banner.
  test('treats an idempotent replay as ordinary success', async () => {
    const workItem = { id: 'wi-1', stateId: 'duly-made' }
    const responseHeaders = new Map([['x-idempotent-replay', 'true']])
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: {
        get: (name) => responseHeaders.get(name.toLowerCase()) ?? null
      },
      json: () => Promise.resolve(workItem)
    })

    const result = await continueReviewReAccreditation({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({ ok: true, workItem })
  })

  test('percent-encodes the work item id into the path', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: 'a/b' })
    })

    await continueReviewReAccreditation({
      workItemId: 'a/b',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/re-accreditation/a%2Fb/continue-review',
      expect.anything()
    )
  })

  test.each([
    [400, 'invalid'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not-found'],
    [409, 'conflict'],
    [500, 'server']
  ])(
    'maps HTTP %s to reason %s with the problem detail',
    async (status, reason) => {
      const fetchImpl = vi.fn().mockResolvedValue({
        ok: false,
        status,
        json: () => Promise.resolve({ detail: `boom ${status}` })
      })

      const result = await continueReviewReAccreditation({
        workItemId: 'wi-1',
        baseUrl: 'http://backend:8085',
        timeoutMs: 1000,
        fetchImpl
      })

      expect(result).toEqual({
        ok: false,
        reason,
        status,
        message: `boom ${status}`
      })
    }
  )

  test('falls back to the problem title when there is no detail', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: () =>
        Promise.resolve({ title: 'Could not continue re-accreditation review' })
    })

    const result = await continueReviewReAccreditation({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'conflict',
      status: 409,
      message: 'Could not continue re-accreditation review'
    })
  })

  test('falls back to a generic message when the problem body is unreadable', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: () => Promise.reject(new Error('not json'))
    })

    const result = await continueReviewReAccreditation({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'server',
      status: 503,
      message: 'Backend returned 503'
    })
  })

  test('returns a network reason and the abort message when the request times out', async () => {
    const abortError = Object.assign(new Error('aborted'), {
      name: 'AbortError'
    })
    const fetchImpl = vi.fn().mockRejectedValue(abortError)

    const result = await continueReviewReAccreditation({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'network',
      message: 'Request timed out'
    })
  })

  test('returns a network reason and the underlying error message on other transport errors', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('connection refused'))

    const result = await continueReviewReAccreditation({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'network',
      message: 'connection refused'
    })
  })

  test('falls back to a generic message when a transport failure carries none', async () => {
    // A rejection that is not an Error instance leaves the transport
    // result with no message at all; the controller still has to put
    // SOMETHING in the banner rather than "undefined".
    const fetchImpl = vi.fn().mockRejectedValue({ name: 'WeirdFailure' })

    const result = await continueReviewReAccreditation({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'network',
      message: 'Request failed'
    })
  })
})

describe('#extendWorkItemSla (RA-131)', () => {
  test('returns ok=true with workItem on 200', async () => {
    const workItem = { id: 'wi-1', stateId: 'submitted' }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await extendWorkItemSla({
      workItemId: 'wi-1',
      reason: 'Need more time',
      additionalDuration: 'P7D',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/wi-1/sla/extend',
      expect.objectContaining({
        method: 'POST',
        signal: expect.any(AbortSignal)
      })
    )
    expect(result).toEqual({ ok: true, workItem })
  })

  test('sends correct JSON body', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: 'wi-1' })
    })

    await extendWorkItemSla({
      workItemId: 'wi-1',
      reason: 'Test reason',
      additionalDuration: 'P14D',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const [, init] = fetchImpl.mock.calls[0]
    const body = JSON.parse(init.body)
    expect(body).toEqual({ reason: 'Test reason', additionalDuration: 'P14D' })
  })

  test('returns forbidden on 403', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: () => Promise.resolve({ title: 'Forbidden' })
    })

    const result = await extendWorkItemSla({
      workItemId: 'wi-1',
      reason: 'reason',
      additionalDuration: 'P7D',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'forbidden',
      status: 403,
      message: 'Forbidden'
    })
  })

  test('returns not-found on 404', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: () => Promise.resolve({ detail: 'Work item not found' })
    })

    const result = await extendWorkItemSla({
      workItemId: 'wi-1',
      reason: 'reason',
      additionalDuration: 'P7D',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'not-found',
      status: 404,
      message: 'Work item not found'
    })
  })

  test('returns conflict on 409', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ title: 'Conflict' })
    })

    const result = await extendWorkItemSla({
      workItemId: 'wi-1',
      reason: 'reason',
      additionalDuration: 'P7D',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'conflict',
      status: 409,
      message: 'Conflict'
    })
  })

  test('returns network reason on AbortError', async () => {
    const abortError = new Error('aborted')
    abortError.name = 'AbortError'
    const fetchImpl = vi.fn().mockRejectedValue(abortError)

    const result = await extendWorkItemSla({
      workItemId: 'wi-1',
      reason: 'reason',
      additionalDuration: 'P7D',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'network',
      message: 'Request timed out'
    })
  })

  test('returns network reason on transport error', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

    const result = await extendWorkItemSla({
      workItemId: 'wi-1',
      reason: 'reason',
      additionalDuration: 'P7D',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'network',
      message: 'ECONNREFUSED'
    })
  })
})

describe('#raiseWorkItemQuery (RA-291)', () => {
  const call = (fetchImpl, extra = {}) =>
    raiseWorkItemQuery({
      workItemId: 'wi-1',
      sections: ['business-plan', 'prn-tonnage'],
      reason: 'Please clarify',
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl,
      ...extra
    })

  test('POSTs sections and reason to the module-scoped query endpoint', async () => {
    const workItem = { id: 'wi-1', stateId: 'queried' }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await call(fetchImpl)

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/re-accreditation/wi-1/query',
      expect.objectContaining({
        method: 'POST',
        signal: expect.any(AbortSignal)
      })
    )
    const [, init] = fetchImpl.mock.calls[0]
    expect(JSON.parse(init.body)).toEqual({
      sections: ['business-plan', 'prn-tonnage'],
      reason: 'Please clarify'
    })
    // The backend resolves the transition itself — no action id is sent.
    expect(init.body).not.toContain('actionId')
    expect(init.headers['content-type']).toBe('application/json')
    expect(result).toEqual({ ok: true, workItem })
  })

  test.each([
    [400, 'invalid'],
    [401, 'unauthorized'],
    [403, 'not-authorized'],
    [404, 'not-found'],
    [409, 'not-allowed'],
    [422, 'invalid'],
    [500, 'server']
  ])('maps HTTP %i to reason %s', async (status, reason) => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status,
      json: () => Promise.resolve({ detail: 'nope' })
    })

    const result = await call(fetchImpl)

    expect(result).toEqual({ ok: false, reason, status, message: 'nope' })
  })

  test('falls back to the problem title then a generic message', async () => {
    const withTitle = await call(
      vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: () => Promise.resolve({ title: 'Conflict' })
      })
    )
    expect(withTitle.message).toBe('Conflict')

    const withNoBody = await call(
      vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: () => Promise.reject(new Error('not json'))
      })
    )
    expect(withNoBody.message).toBe('Backend returned 409')
  })

  test('returns reason=network when fetch throws', async () => {
    const result = await call(
      vi.fn().mockRejectedValue(new Error('connection refused'))
    )

    expect(result).toEqual({
      ok: false,
      reason: 'network',
      message: 'connection refused'
    })
  })

  test('returns a timeout message when the request aborts', async () => {
    const abortError = new Error('aborted')
    abortError.name = 'AbortError'

    const result = await call(vi.fn().mockRejectedValue(abortError))

    expect(result).toEqual({
      ok: false,
      reason: 'network',
      message: 'Request timed out'
    })
  })
})

describe('#recordWorkItemDecision with an effective date (RA-495 AC6)', () => {
  test('adds the effective date to the body', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: 'wi-1' })
    })

    await recordWorkItemDecision({
      workItemId: 'wi-1',
      outcome: 'approved',
      effectiveDate: '2027-03-01',
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl,
      user: { id: 'u-1', name: 'Alice' }
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/wi-1/decision',
      expect.objectContaining({
        body: JSON.stringify({
          outcome: 'approved',
          effectiveDate: '2027-03-01'
        })
      })
    )
  })
})

describe('#recordWorkItemDecision for re-accreditation (RA-410)', () => {
  test('POSTs the outcome to the decision endpoint and returns the work item on 200', async () => {
    const workItem = { id: 'wi-1', stateId: 'approved' }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await recordWorkItemDecision({
      typeSegment: 're-accreditation',
      workItemId: 'wi-1',
      outcome: 'approved',
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl,
      user: { id: 'u-1', name: 'Alice' }
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/re-accreditation/wi-1/decision',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ outcome: 'approved' }),
        headers: expect.objectContaining({
          accept: 'application/json',
          'content-type': 'application/json',
          'x-cdp-user-id': 'u-1',
          'x-cdp-user-name': 'Alice'
        })
      })
    )
    expect(result).toEqual({ ok: true, workItem })
  })

  // The Registration & Accreditation service-unreachable case: management-be
  // exhausts its retries and returns a generic ProblemDetails 500 with NO
  // errorCode and NO state change. fe must surface it as the generic
  // 'server' outcome so the controller shows its catch-all "try again"
  // banner — never a field-bound error.
  test('maps a generic 500 (Registration & Accreditation service unreachable) to reason server with a null errorCode', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () =>
        Promise.resolve({
          title: 'An error occurred',
          detail: 'Operator journey notification failed'
        })
    })

    const result = await recordWorkItemDecision({
      typeSegment: 're-accreditation',
      workItemId: 'wi-1',
      outcome: 'approved',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'server',
      status: 500,
      errorCode: null,
      message: 'Operator journey notification failed'
    })
  })

  test('maps a 409 to a conflict for a replayed decision', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ detail: 'Already decided' })
    })

    const result = await recordWorkItemDecision({
      typeSegment: 're-accreditation',
      workItemId: 'wi-1',
      outcome: 'approved',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'conflict',
      status: 409,
      errorCode: null,
      message: 'Already decided'
    })
  })

  test('reports a network reason with the abort message on an explicit per-call timeout', async () => {
    const abortError = Object.assign(new Error('aborted'), {
      name: 'AbortError'
    })
    const fetchImpl = vi.fn().mockRejectedValue(abortError)

    const result = await recordWorkItemDecision({
      typeSegment: 're-accreditation',
      workItemId: 'wi-1',
      outcome: 'approved',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'network',
      message: 'Request timed out'
    })
  })

  // The whole point of RA-410's fe change: the decision call must NOT inherit
  // the short shared backendApi.timeoutMs, or fe would abort mid-retry and
  // re-open the stranding bug. This proves the default abort fires at the
  // decision-specific budget, well after the shared one would have.
  test('defaults its abort to backendApi.decisionTimeoutMs, not the shared backendApi.timeoutMs', async () => {
    vi.useFakeTimers()
    try {
      let capturedSignal
      const fetchImpl = vi.fn((_url, init) => {
        capturedSignal = init.signal
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
          })
        })
      })

      const promise = recordWorkItemDecision({
        typeSegment: 're-accreditation',
        workItemId: 'wi-1',
        outcome: 'approved',
        baseUrl: 'http://backend:8085',
        fetchImpl
      })

      const sharedTimeout = config.get('backendApi.timeoutMs')
      const decisionTimeout = config.get('backendApi.decisionTimeoutMs')

      // Past the shared timeout: a call using it would already have aborted.
      await vi.advanceTimersByTimeAsync(sharedTimeout + 1000)
      expect(capturedSignal.aborted).toBe(false)

      // Past the decision-specific budget: now, and only now, it aborts.
      await vi.advanceTimersByTimeAsync(decisionTimeout - sharedTimeout)
      expect(capturedSignal.aborted).toBe(true)

      const result = await promise
      expect(result).toEqual({
        ok: false,
        reason: 'network',
        message: 'Request timed out'
      })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('#confirmWorkItemApplicantContact for re-accreditation (RA-527)', () => {
  test('POSTs to the confirm-contact endpoint and returns the work item on 200', async () => {
    const workItem = { id: 'wi-1', stateId: 'approved' }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await confirmWorkItemApplicantContact({
      typeSegment: 're-accreditation',
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl,
      user: { id: 'u-1', name: 'Alice' }
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/re-accreditation/wi-1/confirm-contact',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          accept: 'application/json',
          'x-cdp-user-id': 'u-1',
          'x-cdp-user-name': 'Alice'
        })
      })
    )
    expect(result).toEqual({ ok: true, workItem })
  })

  // The operator journey could not be told the outcome: management-be
  // applies nothing and answers a generic 500.
  test('maps a generic 500 (Registration & Accreditation service unreachable) to reason server', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () =>
        Promise.resolve({
          title: 'Could not confirm applicant contact',
          detail: 'The operator journey could not be notified.'
        })
    })

    const result = await confirmWorkItemApplicantContact({
      typeSegment: 're-accreditation',
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'server',
      status: 500,
      message: 'The operator journey could not be notified.'
    })
  })

  test('maps a 409 (not pending contact) to a conflict', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ detail: 'Not pending contact' })
    })

    const result = await confirmWorkItemApplicantContact({
      typeSegment: 're-accreditation',
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'conflict',
      status: 409,
      message: 'Not pending contact'
    })
  })

  test('reports a network reason on a transport failure', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

    const result = await confirmWorkItemApplicantContact({
      typeSegment: 're-accreditation',
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual(
      expect.objectContaining({ ok: false, reason: 'network' })
    )
  })

  // Like the decision call, management-be gates this on an operator-journey
  // push it retries for up to ~28s before writing anything, so it must not
  // inherit the short shared backendApi.timeoutMs.
  test('defaults its abort to backendApi.decisionTimeoutMs, not the shared backendApi.timeoutMs', async () => {
    vi.useFakeTimers()
    try {
      let capturedSignal
      const fetchImpl = vi.fn((_url, init) => {
        capturedSignal = init.signal
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
          })
        })
      })

      const promise = confirmWorkItemApplicantContact({
        typeSegment: 're-accreditation',
        workItemId: 'wi-1',
        baseUrl: 'http://backend:8085',
        fetchImpl
      })

      const sharedTimeout = config.get('backendApi.timeoutMs')
      const decisionTimeout = config.get('backendApi.decisionTimeoutMs')

      await vi.advanceTimersByTimeAsync(sharedTimeout + 1000)
      expect(capturedSignal.aborted).toBe(false)

      await vi.advanceTimersByTimeAsync(decisionTimeout - sharedTimeout)
      expect(capturedSignal.aborted).toBe(true)

      const result = await promise
      expect(result).toEqual({
        ok: false,
        reason: 'network',
        message: 'Request timed out'
      })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('#raiseWorkItemQuery query-specific timeout', () => {
  // The query call must not inherit the short shared backendApi.timeoutMs:
  // management-be sends an email and pushes to the operator backend before it
  // responds, and an abort before that finished is what left the caseworker
  // seeing a failure for a query that had in fact been raised.
  test('defaults its abort to backendApi.queryTimeoutMs, not the shared backendApi.timeoutMs', async () => {
    vi.useFakeTimers()
    try {
      let capturedSignal
      const fetchImpl = vi.fn((_url, init) => {
        capturedSignal = init.signal
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
          })
        })
      })

      const promise = raiseWorkItemQuery({
        workItemId: 'wi-1',
        sections: ['business-plan'],
        reason: 'Please clarify',
        baseUrl: 'http://backend:8085',
        fetchImpl
      })

      const sharedTimeout = config.get('backendApi.timeoutMs')
      const queryTimeout = config.get('backendApi.queryTimeoutMs')

      await vi.advanceTimersByTimeAsync(sharedTimeout + 1000)
      expect(capturedSignal.aborted).toBe(false)

      await vi.advanceTimersByTimeAsync(queryTimeout - sharedTimeout)
      expect(capturedSignal.aborted).toBe(true)

      expect(await promise).toEqual({
        ok: false,
        reason: 'network',
        message: 'Request timed out'
      })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('#updateRecyclingOperations (RA-469)', () => {
  test('returns ok=true with workItem on 200', async () => {
    const workItem = { id: 'wi-1', stateId: 'submitted' }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R3', 'R12'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/re-accreditation/wi-1/overseas-sites/site-1/recycling-operations',
      expect.objectContaining({
        method: 'PATCH',
        signal: expect.any(AbortSignal)
      })
    )
    expect(result).toEqual({ ok: true, workItem })
  })

  test('sends correct JSON body', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: 'wi-1' })
    })

    await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R5'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const [, init] = fetchImpl.mock.calls[0]
    const body = JSON.parse(init.body)
    expect(body).toEqual({ operationCodes: ['R5'] })
  })

  test('URL-encodes workItemId and siteId', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: 'wi-1' })
    })

    await updateRecyclingOperations({
      workItemId: 'wi/1',
      siteId: 'site 1',
      operationCodes: ['R3'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/re-accreditation/wi%2F1/overseas-sites/site%201/recycling-operations',
      expect.anything()
    )
  })

  test('AC17: sends x-cdp-user-role and x-cdp-user-nation for a standard England user', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: 'wi-1' })
    })

    await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R3'],
      user: {
        id: 'u-1',
        name: 'Alice',
        roles: ['standard', 'role:nation-england']
      },
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const [, init] = fetchImpl.mock.calls[0]
    expect(init.headers['x-cdp-user-role']).toBe('standard')
    expect(init.headers['x-cdp-user-nation']).toBe('England')
  })

  test('AC17: sends x-cdp-user-role=support-readonly and no nation header when the user has no nation role', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: 'wi-1' })
    })

    await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R3'],
      user: { id: 'u-1', name: 'Alice', roles: ['support-readonly'] },
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const [, init] = fetchImpl.mock.calls[0]
    expect(init.headers['x-cdp-user-role']).toBe('support-readonly')
    expect(init.headers['x-cdp-user-nation']).toBeUndefined()
  })

  test('AC17: sends neither header when no user is supplied', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: 'wi-1' })
    })

    await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R3'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    const [, init] = fetchImpl.mock.calls[0]
    expect(init.headers['x-cdp-user-role']).toBeUndefined()
    expect(init.headers['x-cdp-user-nation']).toBeUndefined()
  })

  test('returns invalid on 400', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ detail: 'R12 requires an interim site' })
    })

    const result = await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R12'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'invalid',
      status: 400,
      message: 'R12 requires an interim site'
    })
  })

  test('returns unauthorized on 401', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ title: 'Unauthorized' })
    })

    const result = await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R3'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'unauthorized',
      status: 401,
      message: 'Unauthorized'
    })
  })

  test("returns forbidden on 403 (AC14: another nation's site)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: () => Promise.resolve({ title: 'Forbidden' })
    })

    const result = await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R3'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'forbidden',
      status: 403,
      message: 'Forbidden'
    })
  })

  test('returns not-found on 404', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: () => Promise.resolve({ detail: 'Site not found' })
    })

    const result = await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R3'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'not-found',
      status: 404,
      message: 'Site not found'
    })
  })

  test('returns conflict on 409', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ title: 'Conflict' })
    })

    const result = await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R3'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'conflict',
      status: 409,
      message: 'Conflict'
    })
  })

  test('falls back to a generic message when the problem body has no detail/title', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.reject(new Error('not json'))
    })

    const result = await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R3'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'server',
      status: 500,
      message: 'Backend returned 500'
    })
  })

  test('returns network reason on AbortError', async () => {
    const abortError = new Error('aborted')
    abortError.name = 'AbortError'
    const fetchImpl = vi.fn().mockRejectedValue(abortError)

    const result = await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R3'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'network',
      message: 'Request timed out'
    })
  })

  test('returns network reason on transport error', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

    const result = await updateRecyclingOperations({
      workItemId: 'wi-1',
      siteId: 'site-1',
      operationCodes: ['R3'],
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'network',
      message: 'ECONNREFUSED'
    })
  })
})

describe('#changePaymentDateReAccreditation (RA-576)', () => {
  const base = {
    workItemId: 'wi-1',
    paymentDate: '2026-07-20',
    reason: 'Typo',
    baseUrl: 'http://backend:8085/',
    timeoutMs: 1000
  }

  test('POSTs the date and reason to the change-payment-date endpoint and returns the work item', async () => {
    const workItem = { id: 'wi-1', stateId: 'duly-made' }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await changePaymentDateReAccreditation({
      ...base,
      fetchImpl,
      user: { id: 'u-1', name: 'Alice' }
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/re-accreditation/wi-1/change-payment-date',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ paymentDate: '2026-07-20', reason: 'Typo' }),
        headers: expect.objectContaining({
          'x-cdp-user-id': 'u-1',
          'x-cdp-user-name': 'Alice'
        })
      })
    )
    expect(result).toEqual({ ok: true, workItem })
  })

  test('surfaces the errorCode of a 400 so the controller can bind it to a field', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () =>
        Promise.resolve({
          errorCode: 'payment-date-reason-required',
          field: 'reason',
          detail: 'A reason is required.'
        })
    })

    const result = await changePaymentDateReAccreditation({
      ...base,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'invalid',
      status: 400,
      errorCode: 'payment-date-reason-required',
      message: 'A reason is required.'
    })
  })

  test('maps a 409 to a conflict with a null errorCode and falls back to the title', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ title: 'Could not change payment date' })
    })

    const result = await changePaymentDateReAccreditation({
      ...base,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'conflict',
      status: 409,
      errorCode: null,
      message: 'Could not change payment date'
    })
  })

  test('reports a transport failure as a network error with no status', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('connect refused'))

    const result = await changePaymentDateReAccreditation({
      ...base,
      fetchImpl
    })

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('network')
    expect(result.status).toBeUndefined()
  })
})

describe('#changeValidFromWorkItem (RA-800)', () => {
  const base = {
    workItemId: 'wi-1',
    effectiveDate: '2026-07-20',
    reason: 'Typo',
    baseUrl: 'http://backend:8085/',
    timeoutMs: 1000
  }

  test('POSTs the date and reason to the type-less change-valid-from endpoint', async () => {
    const workItem = { id: 'wi-1', stateId: 'approved-pending-contact' }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await changeValidFromWorkItem({
      ...base,
      fetchImpl,
      user: { id: 'u-1', name: 'Alice' }
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/wi-1/change-valid-from',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ effectiveDate: '2026-07-20', reason: 'Typo' }),
        headers: expect.objectContaining({ 'x-cdp-user-id': 'u-1' })
      })
    )
    expect(result).toEqual({ ok: true, workItem })
  })

  test('surfaces the errorCode of a 400 so the controller can bind it to a field', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () =>
        Promise.resolve({
          errorCode: 'effective-date-reason-required',
          field: 'reason',
          detail: 'A reason is required.'
        })
    })

    expect(await changeValidFromWorkItem({ ...base, fetchImpl })).toEqual({
      ok: false,
      reason: 'invalid',
      status: 400,
      errorCode: 'effective-date-reason-required',
      message: 'A reason is required.'
    })
  })

  test('maps a 409 to a conflict', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ title: 'Wrong state' })
    })

    expect(await changeValidFromWorkItem({ ...base, fetchImpl })).toEqual({
      ok: false,
      reason: 'conflict',
      status: 409,
      errorCode: null,
      message: 'Wrong state'
    })
  })

  test('reports a transport failure as a network error', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('connect refused'))
    const result = await changeValidFromWorkItem({ ...base, fetchImpl })
    expect(result.reason).toBe('network')
  })
})

// RA-495. The type-less Standard-lifecycle endpoints, for any type that has
// opted in management-be side. Same bodies and failure vocabulary as
// re-accreditation's own routes.
describe('Standard-lifecycle endpoints (RA-495)', () => {
  function okFetch(workItem) {
    return vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })
  }

  test('#dulyMakeWorkItem POSTs the payment date to /work-items/{id}/duly-make', async () => {
    const workItem = { id: 'wi-1', stateId: 'duly-made' }
    const fetchImpl = okFetch(workItem)

    const result = await dulyMakeWorkItem({
      workItemId: 'wi-1',
      paymentDate: '2026-10-01',
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl,
      user: { id: 'u-1', name: 'Alice' }
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/wi-1/duly-make',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ paymentDate: '2026-10-01' }),
        headers: expect.objectContaining({ 'x-cdp-user-id': 'u-1' })
      })
    )
    expect(result).toEqual({ ok: true, workItem })
  })

  // RA-782. A type with no payment date sends an empty body.
  test('#dulyMakeWorkItem without a payment date POSTs an empty body', async () => {
    const fetchImpl = okFetch({ id: 'wi-1', stateId: 'duly-made' })

    await dulyMakeWorkItem({
      workItemId: 'wi-1',
      paymentDate: null,
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/wi-1/duly-make',
      expect.objectContaining({ method: 'POST', body: '{}' })
    )
  })

  test('#dulyMakeWorkItem with a typeSegment POSTs to /work-items/{typeSegment}/{id}/duly-make', async () => {
    const fetchImpl = okFetch({ id: 'wi-1', stateId: 'duly-made' })

    await dulyMakeWorkItem({
      workItemId: 'wi-1',
      paymentDate: '2026-10-01',
      typeSegment: 're-accreditation',
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/re-accreditation/wi-1/duly-make',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ paymentDate: '2026-10-01' })
      })
    )
  })

  test('#dulyMakeWorkItem surfaces the payment-date errorCode on a 400', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () =>
        Promise.resolve({
          detail: 'Payment date is in the future',
          errorCode: 'payment-date-in-future',
          field: 'paymentDate'
        })
    })

    const result = await dulyMakeWorkItem({
      workItemId: 'wi-1',
      paymentDate: '2099-01-01',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'invalid',
      status: 400,
      errorCode: 'payment-date-in-future',
      message: 'Payment date is in the future'
    })
  })

  test('#recordWorkItemDecision POSTs the outcome to /work-items/{id}/decision', async () => {
    const workItem = { id: 'wi-1', stateId: 'approved-pending-contact' }
    const fetchImpl = okFetch(workItem)

    const result = await recordWorkItemDecision({
      workItemId: 'wi-1',
      outcome: 'approved',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/wi-1/decision',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ outcome: 'approved' })
      })
    )
    expect(result).toEqual({ ok: true, workItem })
  })

  test('#recordWorkItemDecision maps a 409 to a conflict', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ detail: 'Already decided' })
    })

    const result = await recordWorkItemDecision({
      workItemId: 'wi-1',
      outcome: 'rejected',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'conflict',
      status: 409,
      errorCode: null,
      message: 'Already decided'
    })
  })

  test('#confirmWorkItemApplicantContact POSTs to /work-items/{id}/confirm-contact', async () => {
    const workItem = { id: 'wi-1', stateId: 'approved' }
    const fetchImpl = okFetch(workItem)

    const result = await confirmWorkItemApplicantContact({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/wi-1/confirm-contact',
      expect.objectContaining({ method: 'POST' })
    )
    expect(result).toEqual({ ok: true, workItem })
  })

  test('#confirmWorkItemApplicantContact maps a generic 500 to reason server', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () =>
        Promise.resolve({
          detail: 'The operator journey could not be notified.'
        })
    })

    const result = await confirmWorkItemApplicantContact({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      reason: 'server',
      status: 500,
      message: 'The operator journey could not be notified.'
    })
  })
})

describe('#getDulyMakeDetails (RA-495)', () => {
  test('GETs /work-items/{id}/duly-make and returns the details', async () => {
    const details = {
      workItemId: 'wi-1',
      chargePence: 32800,
      relatedWorkItems: [{ id: 'wi-2', stateId: 'submitted' }]
    }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(details)
    })

    const result = await getDulyMakeDetails({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl,
      user: { id: 'u-1', name: 'Alice' }
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://backend:8085/work-items/wi-1/duly-make',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        headers: expect.objectContaining({
          accept: 'application/json',
          'x-cdp-user-id': 'u-1'
        })
      })
    )
    expect(result).toEqual({ ok: true, details })
  })

  test('returns ok=false with the status on a failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({})
    })

    const result = await getDulyMakeDetails({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({
      ok: false,
      status: 400,
      error: 'Backend returned 400'
    })
  })

  test('returns the transport error when fetch throws', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

    const result = await getDulyMakeDetails({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toEqual({ ok: false, error: 'ECONNREFUSED' })
  })
})

describe('#raiseWorkItemQuery for add-ORS (RA-698)', () => {
  test('POSTs only the reason to the type-less query endpoint', async () => {
    const workItem = { id: 'wi-1', stateId: 'queried' }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await raiseWorkItemQuery({
      workItemId: 'wi-1',
      typeId: 'add-overseas-site',
      reason: 'Check the address',
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl
    })

    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('http://backend:8085/work-items/wi-1/query')
    expect(JSON.parse(init.body)).toEqual({ reason: 'Check the address' })
    expect(result).toEqual({ ok: true, workItem })
  })
})

describe('#continueReviewWorkItem (RA-698)', () => {
  test('POSTs body-less to the type-less continue-review endpoint', async () => {
    const workItem = { id: 'wi-1', stateId: 'assessment-in-progress' }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(workItem)
    })

    const result = await continueReviewWorkItem({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085/',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(fetchImpl.mock.calls[0][0]).toBe(
      'http://backend:8085/work-items/wi-1/continue-review'
    )
    expect(fetchImpl.mock.calls[0][1].method).toBe('POST')
    expect(result).toEqual({ ok: true, workItem })
  })

  test('maps a 409 to a conflict', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ detail: 'wrong state' })
    })

    const result = await continueReviewWorkItem({
      workItemId: 'wi-1',
      baseUrl: 'http://backend:8085',
      timeoutMs: 1000,
      fetchImpl
    })

    expect(result).toMatchObject({ ok: false, reason: 'conflict', status: 409 })
  })
})
