import { describe, expect, it } from 'vitest'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { checkSourceBudget, measureSource } from '../../scripts/check-source-size.mjs'

function cleanupFixture(root: string, parent: string): void {
  const target = path.resolve(root)
  if (path.dirname(target) !== parent || !path.basename(target).startsWith('cf-navs-source-size-')) {
    throw new Error('Refusing cleanup outside the owned source-budget fixture')
  }
  rmSync(target, { recursive: true, force: true })
}

function fixture(run: (root: string, write: (file: string, text: string) => void) => void): void {
  const parent = path.resolve(tmpdir())
  const root = mkdtempSync(path.join(parent, 'cf-navs-source-size-'))
  const write = (file: string, text: string): void => {
    const target = path.join(root, file)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, text, 'utf8')
  }
  try {
    run(root, write)
  } finally {
    cleanupFixture(root, parent)
  }
}

describe('product source budget gate', () => {
  it('measures empty directories and empty files without phantom lines', () => fixture((root, write) => {
    mkdirSync(path.join(root, 'src'))
    expect(measureSource(root).totals).toEqual({ files: 0, physicalLines: 0, nonEmptyLines: 0, utf8Bytes: 0 })
    write('src/empty.ts', '')
    expect(measureSource(root).totals).toEqual({ files: 1, physicalLines: 0, nonEmptyLines: 0, utf8Bytes: 0 })
  }))

  it('counts newly created source and JSON files without a Git repository', () => fixture((root, write) => {
    expect(measureSource(root).totals.files).toBe(0)
    write('src/new-controller.ts', 'export const answer = 42\n')
    expect(measureSource(root).totals.files).toBe(1)
    write('src/presets/new.json', '{"label":"新增"}')
    expect(measureSource(root).totals).toEqual({
      files: 2, physicalLines: 2, nonEmptyLines: 2,
      utf8Bytes: Buffer.byteLength('export const answer = 42\n{"label":"新增"}'),
    })
  }))

  it('counts multiline LF and CRLF content and preserves UTF-8 byte differences', () => fixture((root, write) => {
    const lf = '// 中文\n\nexport {}\n'
    const crlf = lf.replace(/\n/g, '\r\n')
    write('src/lf.ts', lf)
    write('src/crlf.ts', crlf)
    write('worker/no-final-newline.ts', 'export {}')
    expect(measureSource(root).totals).toEqual({
      files: 3, physicalLines: 7, nonEmptyLines: 5,
      utf8Bytes: Buffer.byteLength(lf) + Buffer.byteLength(crlf) + Buffer.byteLength('export {}'),
    })
    expect(Buffer.byteLength(crlf) - Buffer.byteLength(lf)).toBe(3)
  }))

  it('includes all product roots and source formats while excluding dependencies and output', () => fixture((root, write) => {
    for (const file of ['src/app.ts', 'worker/api.mjs', 'shared/preset.json', 'server/main.js', 'public/index.html', 'browser-extension/main.css', 'public/schema.sql', 'src/view.svelte']) write(file, 'content\n')
    for (const file of ['tests/test.ts', 'docs/example.html', 'scripts/check.mjs', 'build/generated.js', 'src/node_modules/dependency.js', 'src/build/output.js', 'src/dist/output.js', 'src/image.png']) write(file, 'ignored\n')
    const result = measureSource(root)
    expect(result.totals).toEqual({ files: 8, physicalLines: 8, nonEmptyLines: 8, utf8Bytes: 64 })
    expect(Object.keys(result.directories)).toEqual(['src', 'worker', 'shared', 'server', 'public', 'browser-extension'])
    expect(result.directories.src.files).toBe(2)
  }))

  it('passes at every exact limit and rejects measured overruns or invalid budgets', () => fixture((root, write) => {
    write('src/app.ts', 'export {}\n\n')
    const sizes = measureSource(root).totals
    expect(checkSourceBudget(sizes, sizes)).toEqual([])
    for (const metric of ['physicalLines', 'nonEmptyLines', 'utf8Bytes'] as const) {
      expect(checkSourceBudget(sizes, { ...sizes, [metric]: sizes[metric] - 1 })).toEqual([
        `${metric} ${sizes[metric]} > budget ${sizes[metric] - 1}`,
      ])
    }
    expect(() => checkSourceBudget(sizes, {})).toThrow('Invalid source budget')
    expect(() => checkSourceBudget(sizes, { ...sizes, utf8Bytes: -1 })).toThrow('Invalid source budget')
  }))

  it('exits nonzero when the CLI encounters an actual over-budget working tree', () => fixture((root, write) => {
    write('src/new.ts', 'export {}\n')
    write('source-budget.json', JSON.stringify({ physicalLines: 0, nonEmptyLines: 0, utf8Bytes: 0 }))
    mkdirSync(path.join(root, 'scripts'))
    const checker = path.join(root, 'scripts/check-source-size.mjs')
    copyFileSync(fileURLToPath(new URL('../../scripts/check-source-size.mjs', import.meta.url)), checker)
    const result = spawnSync(process.execPath, [checker], { cwd: root, encoding: 'utf8' })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('product source (1 files): 1 lines, 1 non-empty lines, 10 UTF-8 bytes')
    expect(result.stderr).toContain('source budget exceeded: physicalLines 1 > budget 0')
    expect(result.stderr).toContain('source budget exceeded: utf8Bytes 10 > budget 0')
  }))

  it('ships three integer caps and wires one source check into the CI verify job', () => {
    const budget = JSON.parse(readFileSync('source-budget.json', 'utf8'))
    for (const metric of ['physicalLines', 'nonEmptyLines', 'utf8Bytes']) expect(Number.isSafeInteger(budget[metric])).toBe(true)
    const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts
    expect(scripts['check:source']).toBe('node scripts/check-source-size.mjs')
    expect(readFileSync('.github/workflows/ci.yml', 'utf8').match(/run: npm run check:source/g)).toHaveLength(1)
  })
})
