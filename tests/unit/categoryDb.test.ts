import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { createSqliteD1 } from '../helpers/d1Sqlite'
import {
  CategoryConflictError,
  CategoryValidationError,
  batchDeleteCategories,
  createCategory,
  deleteCategory,
  sortCategories,
  updateCategory,
} from '../../worker/lib/db/categories'

const schema = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
const sqliteInstances: ReturnType<typeof createSqliteD1>[] = []
afterEach(() => {
  for (const instance of sqliteInstances.splice(0)) instance.close()
})

function sqliteDb() {
  const instance = createSqliteD1(schema)
  sqliteInstances.push(instance)
  return instance.sqlite
}

type StatementHandler = {
  all?: (params: unknown[]) => unknown[]
  first?: (params: unknown[]) => unknown
}

function createDb(handlerForSql: (sql: string) => StatementHandler) {
  const prepared: Array<{ sql: string; params: unknown[] }> = []
  let batchCalls = 0
  let runCalls = 0

  const db = {
    prepare(sql: string) {
      const entry = { sql, params: [] as unknown[] }
      prepared.push(entry)
      const handler = handlerForSql(sql)
      const statement = {
        sql,
        entry,
        handler,
        bind(...params: unknown[]) {
          entry.params = params
          return statement
        },
        async all() {
          if (sql === 'PRAGMA table_info(bookmarks)') {
            return { results: [{ name: 'icon_source' }, { name: 'icon_blob' }, { name: 'icon_background_color' }, { name: 'description_mode' }] }
          }
          if (sql === 'PRAGMA table_info(categories)') {
            return { results: [{ name: 'id' }, { name: 'parent_id' }, { name: 'title' }, { name: 'icon' }, { name: 'sort' }, { name: 'created_at' }] }
          }
          return { results: handler.all?.(entry.params) ?? [] }
        },
        async first() {
          return handler.first?.(entry.params) ?? null
        },
        async run() {
          runCalls += 1
          return { meta: { changes: 1 } }
        },
      }
      return statement
    },
    async batch(statements: Array<{ sql?: string; entry?: { params: unknown[] }; handler?: StatementHandler }>) {
      // Schema DDL/internal initialization is not a category mutation. Count actual business DML.
      if (statements.some((statement) => /^\s*(?:UPDATE|DELETE FROM|INSERT INTO) categories\b/.test(statement.sql ?? ''))) batchCalls += 1
      // Mutations now commit through one batch (business write + data_version bump);
      // RETURNING rows come back as batch results like D1.
      return statements.map((statement) => {
        const row = /\bRETURNING\b/.test(statement.sql ?? '') ? statement.handler?.first?.(statement.entry?.params ?? []) : null
        return { meta: { changes: 1 }, results: row ? [row] : [] }
      })
    },
  }

  return {
    db: db as unknown as D1Database,
    prepared,
    get batchCalls() { return batchCalls },
    get runCalls() { return runCalls },
  }
}

describe('category database hierarchy rules', () => {
  it('creates root categories with sort scoped to the root sibling set', async () => {
    const fake = createDb((sql) => ({
      first: () => sql.startsWith('INSERT INTO categories')
        ? { id: 5, parent_id: null, title: 'Root', icon: null, sort: 2, created_at: 100 }
        : null,
    }))

    await createCategory(fake.db, { title: 'Root', parent_id: null })
    const insert = fake.prepared.find((entry) => entry.sql.startsWith('INSERT INTO categories'))!
    expect(insert.sql).toContain('WHERE parent_id IS ?')
    expect(insert.params[0]).toBeNull()
    expect(insert.params.at(-1)).toBeNull()
  })

  it('rejects partial sibling sorting before writing any updates', async () => {
    const fake = createDb((sql) => ({
      all: () => sql.startsWith('SELECT id FROM categories') ? [{ id: 1 }, { id: 2 }] : [],
    }))

    await expect(sortCategories(fake.db, { parent_id: null, ids: [2] }))
      .rejects.toBeInstanceOf(CategoryValidationError)
    expect(fake.batchCalls).toBe(0)
  })

  it('sorts only after the complete sibling set has been validated', async () => {
    const fake = createDb((sql) => ({
      all: () => sql.startsWith('SELECT id FROM categories') ? [{ id: 1 }, { id: 2 }] : [],
    }))

    await sortCategories(fake.db, { parent_id: null, ids: [2, 1] })
    // Sort chunk and data_version bump are one atomic batch, never a separate run().
    expect(fake.batchCalls).toBe(1)
    expect(fake.runCalls).toBe(0)
    expect(fake.prepared.some((entry) => entry.sql.includes("'data_version'"))).toBe(true)
    expect(fake.prepared.some((entry) => entry.sql.startsWith('UPDATE categories SET sort'))).toBe(true)
  })

  it('blocks deletion when the category still owns child categories', async () => {
    const fake = createDb((sql) => ({
      all: () => sql.startsWith('SELECT parent_id, COUNT(*)') ? [{ parent_id: 1, count: 2 }] : [],
    }))

    await expect(deleteCategory(fake.db, 1)).rejects.toBeInstanceOf(CategoryConflictError)
    expect(fake.batchCalls).toBe(0)
  })

  it('puts the no-children condition on the category DELETE itself', async () => {
    const fake = createDb(() => ({ all: () => [] }))

    await expect(deleteCategory(fake.db, 1)).resolves.toBe(true)
    const deletion = fake.prepared.find((entry) => entry.sql.startsWith('DELETE FROM categories'))!
    expect(deletion.sql).toContain('NOT EXISTS (SELECT 1 FROM categories child WHERE child.parent_id IN')
    expect(deletion.params.map((value) => JSON.parse(String(value)))).toEqual([[1], [1]])
  })

  it('preserves the existing parent when legacy update payloads omit parent_id', async () => {
    const fake = createDb((sql) => ({
      first: () => {
        if (sql.startsWith('SELECT id, parent_id')) {
          return { id: 3, parent_id: 1, title: 'Child', icon: null, sort: 0, created_at: 100 }
        }
        if (sql.startsWith('UPDATE categories SET title')) {
          return { id: 3, parent_id: 1, title: 'Updated', icon: null, sort: 0, created_at: 100 }
        }
        return null
      },
    }))

    await expect(updateCategory(fake.db, 3, { title: 'Updated', icon: null })).resolves.toMatchObject({
      id: 3,
      parent_id: 1,
    })
    const params = fake.prepared.find((entry) => entry.sql.startsWith('UPDATE categories SET title'))?.params
    expect(params?.[0]).toBe('Updated')
    expect(params?.slice(-3)).toEqual([null, 3, 1])
  })

  it('rejects using a second-level category as a parent', async () => {
    const fake = createDb((sql) => ({
      first: () => sql.startsWith('SELECT id, parent_id')
        ? { id: 2, parent_id: 1, title: 'Child', icon: null, sort: 0, created_at: 100 }
        : null,
    }))

    await expect(createCategory(fake.db, { title: 'Grandchild', parent_id: 2 }))
      .rejects.toBeInstanceOf(CategoryValidationError)
    expect(fake.prepared.some((entry) => entry.sql.startsWith('INSERT INTO categories'))).toBe(false)
  })

  it('rejects moving a root category that still has children', async () => {
    const fake = createDb((sql) => ({
      first: (params) => {
        if (sql.startsWith('SELECT id, parent_id')) {
          return Number(params[0]) === 3
            ? { id: 3, parent_id: null, title: 'Root', icon: null, sort: 0, created_at: 100 }
            : { id: 1, parent_id: null, title: 'Target', icon: null, sort: 0, created_at: 100 }
        }
        if (sql.startsWith('SELECT id FROM categories WHERE parent_id')) return { id: 4 }
        return null
      },
    }))

    await expect(updateCategory(fake.db, 3, { title: 'Root', parent_id: 1 }))
      .rejects.toBeInstanceOf(CategoryValidationError)
    expect(fake.prepared.some((entry) => entry.sql.startsWith('UPDATE categories'))).toBe(false)
  })

  it('guards child creation in SQL against a concurrent parent move', async () => {
    const fake = createDb((sql) => ({
      first: () => sql.startsWith('SELECT id, parent_id')
        ? { id: 1, parent_id: null, title: 'Root', icon: null, sort: 0, created_at: 100 }
        : sql.startsWith('INSERT INTO categories')
          ? { id: 5, parent_id: 1, title: 'Child', icon: null, sort: 0, created_at: 100 }
          : null,
    }))

    await createCategory(fake.db, { title: 'Child', parent_id: 1 })
    const insert = fake.prepared.find((entry) => entry.sql.startsWith('INSERT INTO categories'))!
    expect(insert.sql).toContain('EXISTS (SELECT 1 FROM categories WHERE id = ? AND parent_id IS NULL)')
    expect(insert.params.at(-1)).toBe(1)
  })

  it('guards root moves against a concurrent child creation', async () => {
    const fake = createDb((sql) => ({
      first: (params) => {
        if (sql.startsWith('SELECT id, parent_id')) return Number(params[0]) === 3
          ? { id: 3, parent_id: null, title: 'Root', icon: null, sort: 0, created_at: 100 }
          : { id: 1, parent_id: null, title: 'Target', icon: null, sort: 0, created_at: 100 }
        if (sql.startsWith('SELECT id FROM categories WHERE parent_id')) return null
        if (sql.startsWith('UPDATE categories SET title')) return { id: 3, parent_id: 1, title: 'Root', icon: null, sort: 0, created_at: 100 }
        return null
      },
    }))

    await updateCategory(fake.db, 3, { title: 'Root', parent_id: 1 })
    const update = fake.prepared.find((entry) => entry.sql.startsWith('UPDATE categories SET title'))!
    expect(update.sql).toContain('WHERE id = ? AND parent_id IS ? AND NOT EXISTS (SELECT 1 FROM categories WHERE parent_id = ?)')
    expect(update.sql).toContain('AND EXISTS (SELECT 1 FROM categories WHERE id = ? AND parent_id IS NULL)')
    expect(update.params.slice(-4)).toEqual([3, null, 3, 1])
  })

  it('rejects a child insert in SQL when the parent is missing or no longer a root', async () => {
    const fake = createDb((sql) => ({
      first: () => sql.startsWith('SELECT id, parent_id')
        ? { id: 1, parent_id: null, title: 'Root', icon: null, sort: 0, created_at: 100 }
        : sql.startsWith('INSERT INTO categories')
          ? { id: 5, parent_id: 1, title: 'Child', icon: null, sort: 0, created_at: 100 }
          : null,
    }))
    await createCategory(fake.db, { title: 'Child', parent_id: 1 })
    const insert = fake.prepared.find((entry) => entry.sql.startsWith('INSERT INTO categories'))!
    const db = sqliteDb()
    db.exec("INSERT INTO categories(id, parent_id, title, sort, created_at) VALUES (1, NULL, 'Root', 0, 1)")
    db.exec("INSERT INTO categories(id, parent_id, title, sort, created_at) VALUES (2, 1, 'Child', 0, 1)")
    // Same SQL, parent still a root: one row inserted.
    expect(db.prepare(insert.sql).all(...(insert.params as Array<string | number | null>))).toHaveLength(1)
    // Parent moved to be a child: the guard must yield 0 rows (not an aggregate row).
    db.exec('UPDATE categories SET parent_id = 2 WHERE id = 1')
    expect(db.prepare(insert.sql).all(...(insert.params as Array<string | number | null>))).toHaveLength(0)
    // Parent deleted: also 0 rows.
    db.exec('DELETE FROM categories')
    expect(db.prepare(insert.sql).all(...(insert.params as Array<string | number | null>))).toHaveLength(0)
  })

  it('rejects a move in SQL when the new parent was deleted or became a child', async () => {
    const fake = createDb((sql) => ({
      first: (params) => {
        if (sql.startsWith('SELECT id, parent_id')) return Number(params[0]) === 3
          ? { id: 3, parent_id: null, title: 'Root', icon: null, sort: 0, created_at: 100 }
          : { id: 1, parent_id: null, title: 'Target', icon: null, sort: 0, created_at: 100 }
        if (sql.startsWith('SELECT id FROM categories WHERE parent_id')) return null
        if (sql.startsWith('UPDATE categories SET title')) return { id: 3, parent_id: 1, title: 'Root', icon: null, sort: 0, created_at: 100 }
        return null
      },
    }))
    await updateCategory(fake.db, 3, { title: 'Root', parent_id: 1 })
    const update = fake.prepared.find((entry) => entry.sql.startsWith('UPDATE categories SET title'))!
    const db = sqliteDb()
    db.exec("INSERT INTO categories(id, parent_id, title, sort, created_at) VALUES (3, NULL, 'Root', 0, 1), (9, NULL, 'Other', 0, 1)")
    // New parent 1 is missing: move must not happen.
    expect(db.prepare(update.sql).all(...(update.params as Array<string | number | null>))).toHaveLength(0)
    expect(db.prepare('SELECT parent_id FROM categories WHERE id = 3').get()).toEqual({ parent_id: null })
    // New parent 1 exists but is a second-level category: move must not happen.
    db.exec("INSERT INTO categories(id, parent_id, title, sort, created_at) VALUES (1, 9, 'Target', 0, 1)")
    expect(db.prepare(update.sql).all(...(update.params as Array<string | number | null>))).toHaveLength(0)
    // New parent 1 is a root category: move succeeds.
    db.exec('UPDATE categories SET parent_id = NULL WHERE id = 1')
    expect(db.prepare(update.sql).all(...(update.params as Array<string | number | null>))).toHaveLength(1)
    expect(db.prepare('SELECT parent_id FROM categories WHERE id = 3').get()).toEqual({ parent_id: 1 })
  })

  it('rejects the entire category batch delete when any selected root has children', async () => {
    const fake = createDb((sql) => ({
      all: () => sql.startsWith('SELECT parent_id, COUNT(*)') ? [{ parent_id: 1, count: 1 }] : [],
    }))

    await expect(batchDeleteCategories(fake.db, [1, 2])).rejects.toBeInstanceOf(CategoryConflictError)
    expect(fake.batchCalls).toBe(0)
  })

  it('uses bounded JSON parameters for large batch category deletes', async () => {
    const fake = createDb(() => ({ all: () => [] }))
    await batchDeleteCategories(fake.db, Array.from({ length: 500 }, (_, index) => index + 1))

    const mutationStatements = fake.prepared.filter(({ sql }) => sql.includes('json_each') || sql.includes('DELETE FROM'))
    expect(mutationStatements.length).toBeGreaterThan(0)
    expect(mutationStatements.some(({ sql, params }) => sql.includes('json_each') && params.length <= 3)).toBe(true)
  })
})
