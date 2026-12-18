import { afterEach, describe, expect, it, vi } from 'vitest'
import { noStore } from '../../worker/lib/response'
import { databaseIsReachable, isMissingTableError, sessionStoreIsReachable } from '../../worker/lib/setupAvailability'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('setup availability helpers', () => {
  it('marks setup responses no-store without replacing them', () => {
    const response = new Response('ok')

    expect(noStore(response)).toBe(response)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  it('recognizes missing-table errors from Error and string values', () => {
    expect(isMissingTableError(new Error('D1_ERROR: NO SUCH TABLE: settings'))).toBe(true)
    expect(isMissingTableError('no such table: bookmarks')).toBe(true)
    expect(isMissingTableError(new Error('database is locked'))).toBe(false)
  })

  it('reports a reachable database after a successful probe', async () => {
    const first = vi.fn().mockResolvedValue({ ok: 1 })
    const db = { prepare: vi.fn(() => ({ first })) } as unknown as D1Database

    await expect(databaseIsReachable(db, 'install')).resolves.toBe(true)
    expect(db.prepare).toHaveBeenCalledWith('SELECT 1 AS ok')
    expect(first).toHaveBeenCalledOnce()
  })

  it('logs database probe failures under the route scope', async () => {
    const failure = new Error('D1 unavailable')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const db = { prepare: () => ({ first: async () => { throw failure } }) } as unknown as D1Database

    await expect(databaseIsReachable(db, 'recover')).resolves.toBe(false)
    expect(log).toHaveBeenCalledWith('[recover] database probe failed:', failure)
  })

  it('uses the caller probe key and preserves session-store failure logs', async () => {
    const failure = new Error('KV unavailable')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const get = vi.fn().mockRejectedValue(failure)
    const session = { get } as unknown as KVNamespace

    await expect(sessionStoreIsReachable(session, 'recover', '__recover_probe__')).resolves.toBe(false)
    expect(get).toHaveBeenCalledWith('__recover_probe__')
    expect(log).toHaveBeenCalledWith('[recover] session store probe failed:', failure)
  })
})
