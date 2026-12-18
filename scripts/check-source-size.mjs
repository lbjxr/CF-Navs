#!/usr/bin/env node
// Product source budget: read the working tree, including new files, without Git or a build.
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIRECTORIES = ['src', 'worker', 'shared', 'server', 'public', 'browser-extension']
const EXTENSIONS = new Set(['.ts', '.svelte', '.js', '.mjs', '.css', '.html', '.sql', '.json'])
const EXCLUDED_DIRECTORIES = new Set(['node_modules', '.git', 'build', 'dist', 'dist-server'])
const METRICS = ['physicalLines', 'nonEmptyLines', 'utf8Bytes']
const emptySize = () => ({ files: 0, physicalLines: 0, nonEmptyLines: 0, utf8Bytes: 0 })

/** Measure only product directories; tests, docs and verification scripts are outside the budget. */
export function measureSource(rootDir) {
  const totals = emptySize()
  /** @type {Record<string, ReturnType<typeof emptySize>>} */
  const directories = {}
  for (const name of DIRECTORIES) {
    const size = emptySize()
    directories[name] = size
    const directory = path.join(rootDir, name)
    function visit(current) {
      if (lstatSync(current).isSymbolicLink()) throw new Error(`Source directory cannot be a symlink: ${current}`)
      for (const entry of readdirSync(current, { withFileTypes: true })) {
        const file = path.join(current, entry.name)
        if (entry.isSymbolicLink()) throw new Error(`Source entry cannot be a symlink: ${file}`)
        if (entry.isDirectory()) {
          if (!EXCLUDED_DIRECTORIES.has(entry.name)) visit(file)
        } else if (entry.isFile() && EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
          const buffer = readFileSync(file)
          const lines = buffer.length ? buffer.toString('utf8').split(/\r\n?|\n/) : []
          // A final newline terminates its preceding line; it does not add another physical line.
          if (lines.at(-1) === '') lines.pop()
          size.files += 1
          size.physicalLines += lines.length
          size.nonEmptyLines += lines.filter((line) => line.trim()).length
          size.utf8Bytes += buffer.length
        }
      }
    }
    if (existsSync(directory)) visit(directory)
    for (const metric of ['files', ...METRICS]) totals[metric] += size[metric]
  }
  return { directories, totals }
}

/** Return each exceeded limit; missing or invalid limits fail rather than disabling the gate. */
export function checkSourceBudget(sizes, budget) {
  const failures = []
  for (const metric of METRICS) {
    if (!Number.isSafeInteger(budget[metric]) || budget[metric] < 0) throw new Error(`Invalid source budget: ${metric}`)
    if (sizes[metric] > budget[metric]) failures.push(`${metric} ${sizes[metric]} > budget ${budget[metric]}`)
  }
  return failures
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const budget = JSON.parse(readFileSync(path.join(rootDir, 'source-budget.json'), 'utf8'))
  const { totals } = measureSource(rootDir)
  console.log(`product source (${totals.files} files): ${totals.physicalLines} lines, ${totals.nonEmptyLines} non-empty lines, ${totals.utf8Bytes} UTF-8 bytes`)
  const failures = checkSourceBudget(totals, budget)
  if (failures.length > 0) {
    for (const failure of failures) console.error(`source budget exceeded: ${failure}`)
    process.exitCode = 1
  } else {
    console.log('source budget: ok')
  }
}
