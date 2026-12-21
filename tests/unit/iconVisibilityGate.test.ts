import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { createSqliteD1 } from '../helpers/d1Sqlite'
import { isBookmarkIconAnonymouslyVisibleById } from '../../worker/lib/db/bookmarks'
import { isCategoryIconAnonymouslyVisible } from '../../worker/lib/db/categories'

// 公开模式闸门折进可见性查询后，判定必须在真实 SQLite 上成立：
// 站点只对登录可见时匿名请求一律不可见，缺行或非 JSON true 按不可见处理（fail-closed）。

const schema = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
const open: ReturnType<typeof createSqliteD1>[] = []
afterEach(() => { for (const instance of open.splice(0)) instance.close() })

function database(publicMode?: string) {
  const instance = createSqliteD1(schema)
  open.push(instance)
  instance.sqlite.exec("INSERT INTO categories(id,parent_id,title,sort,created_at) VALUES(1,NULL,'Root',0,1)")
  instance.sqlite.exec("INSERT INTO categories(id,parent_id,title,sort,created_at) VALUES(2,1,'Child',0,1)")
  instance.sqlite.exec("INSERT INTO bookmarks(id,category_id,title,url,sort,created_at) VALUES(10,1,'Public','https://a.example',0,1)")
  instance.sqlite.exec("INSERT INTO bookmarks(id,category_id,title,url,sort,created_at) VALUES(11,2,'Deep','https://b.example',0,1)")
  if (publicMode !== undefined) {
    instance.sqlite.prepare('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)').run('public_mode', publicMode)
  } else {
    instance.sqlite.prepare('DELETE FROM settings WHERE key = ?').run('public_mode')
  }
  return instance
}

describe('anonymous icon visibility gate', () => {
  it('serves public objects only while public mode is enabled', async () => {
    const instance = database('true')

    expect(await isBookmarkIconAnonymouslyVisibleById(instance.db, 10)).toBe(true)
    expect(await isCategoryIconAnonymouslyVisible(instance.db, 1)).toBe(true)
  })

  it('hides every object while public mode is off', async () => {
    const instance = database('false')

    expect(await isBookmarkIconAnonymouslyVisibleById(instance.db, 10)).toBe(false)
    expect(await isBookmarkIconAnonymouslyVisibleById(instance.db, 11)).toBe(false)
    expect(await isCategoryIconAnonymouslyVisible(instance.db, 1)).toBe(false)
  })

  it('fails closed when public_mode is missing or not a JSON boolean', async () => {
    for (const value of [undefined, '"true"', '1', 'not-json']) {
      const instance = database(value)
      expect(await isBookmarkIconAnonymouslyVisibleById(instance.db, 10)).toBe(false)
      expect(await isCategoryIconAnonymouslyVisible(instance.db, 1)).toBe(false)
    }
  })

  it('still hides private objects and private ancestors while public mode is on', async () => {
    const instance = database('true')
    instance.sqlite.exec('UPDATE bookmarks SET is_private = 1 WHERE id = 10')
    instance.sqlite.exec('UPDATE categories SET is_private = 1 WHERE id = 2')

    expect(await isBookmarkIconAnonymouslyVisibleById(instance.db, 10)).toBe(false)
    expect(await isBookmarkIconAnonymouslyVisibleById(instance.db, 11)).toBe(false)
    expect(await isCategoryIconAnonymouslyVisible(instance.db, 1)).toBe(true)
    expect(await isCategoryIconAnonymouslyVisible(instance.db, 2)).toBe(false)
  })
})
