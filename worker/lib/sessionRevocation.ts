import { ensureSchema, withSchemaRetry } from './db/schema'

// D1 tombstones are authoritative; direct DB queries (without Sessions API) use the primary.
// Keep the old KV key format solely to honor pre-upgrade revocations until those tokens expire.
export async function revokedSessionKey(token: string): Promise<string> {
  return `revoked:${await tokenDigest(token)}`
}

async function tokenDigest(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  let hex = ''
  for (const byte of new Uint8Array(digest)) hex += byte.toString(16).padStart(2, '0')
  return hex
}

export async function revokeSession(
  db: D1Database,
  token: string,
  expiresAt: number,
  now = Date.now(),
): Promise<void> {
  if (expiresAt <= now) return
  await ensureSchema(db)
  const hash = await tokenDigest(token)
  await db.batch([
    db.prepare('DELETE FROM session_revocations WHERE expires_at <= ?').bind(now),
    db.prepare(`INSERT INTO session_revocations (token_hash, expires_at) VALUES (?, ?)
      ON CONFLICT(token_hash) DO UPDATE SET expires_at = MAX(session_revocations.expires_at, excluded.expires_at)`)
      .bind(hash, expiresAt),
  ])
}

export async function isSessionRevoked(db: D1Database, token: string): Promise<boolean> {
  const hash = await tokenDigest(token)
  const row = await withSchemaRetry(db, () => db.prepare(
    'SELECT 1 AS revoked FROM session_revocations WHERE token_hash = ? AND expires_at > ?',
  ).bind(hash, Date.now()).first())
  return row !== null
}
