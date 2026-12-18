export function isMissingTableError(error: unknown): boolean {
  return (error instanceof Error ? error.message : String(error))
    .toLowerCase()
    .includes('no such table')
}

export async function databaseIsReachable(db: D1Database, scope: 'install' | 'recover'): Promise<boolean> {
  try {
    await db.prepare('SELECT 1 AS ok').first()
    return true
  } catch (error) {
    console.error(`[${scope}] database probe failed:`, error)
    return false
  }
}

export async function sessionStoreIsReachable(
  session: KVNamespace,
  scope: 'install' | 'recover',
  probeKey: string,
): Promise<boolean> {
  try {
    await session.get(probeKey)
    return true
  } catch (error) {
    console.error(`[${scope}] session store probe failed:`, error)
    return false
  }
}
