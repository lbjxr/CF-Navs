import type { Env } from '../types'

// Retain the complete binding guard for legacy tombstones and installation probes.
export function hasSessionBinding(env: Partial<Env>): boolean {
  const session = env.SESSION
  return Boolean(
    session &&
    typeof session.get === 'function' &&
    typeof session.put === 'function' &&
    typeof session.delete === 'function',
  )
}
