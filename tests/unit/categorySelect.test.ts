import { describe, expect, it } from 'vitest'
import {
  buildCategoryTreeOptions,
  buildParentCategoryOptions,
  findCategoryTreeOption,
  getCategoryTreeExpandedRootIds,
  getCategoryTreeOptionLabel,
  type CategorySelectSource,
} from '../../src/lib/categorySelect'

const categories = [
  { id: 1, parent_id: null, title: 'Tools', sort: 1 },
  { id: 2, parent_id: null, title: 'Docs', sort: 0 },
  { id: 3, parent_id: 1, title: 'Frontend', sort: 1 },
  { id: 4, parent_id: 1, title: 'Backend', sort: 0 },
]

describe('category tree select helpers', () => {
  it('groups roots and children in sibling sort order without flattening titles', () => {
    expect(buildCategoryTreeOptions(categories)).toEqual([
      { id: 2, title: 'Docs', children: [] },
      {
        id: 1,
        title: 'Tools',
        children: [
          { id: 4, title: 'Backend', children: [] },
          { id: 3, title: 'Frontend', children: [] },
        ],
      },
    ])
  })

  it('offers only other root categories as possible parents', () => {
    expect(buildParentCategoryOptions(categories, 1)).toEqual([
      { id: 2, title: 'Docs', children: [] },
    ])
  })

  it('groups children before their parents using numeric ids without changing the source', () => {
    const input: CategorySelectSource[] = [
      { id: '4', parent_id: '1', title: 'First child', sort: 0 },
      { id: 3, parent_id: 1, title: 'Second child', sort: 1 },
      { id: '1', parent_id: null, title: 'Root', sort: 0 },
    ]
    const original = input.map((category) => ({ ...category }))
    input.forEach(Object.freeze)
    Object.freeze(input)

    expect(buildCategoryTreeOptions(input)).toEqual([{
      id: '1', title: 'Root', children: [
        { id: '4', title: 'First child', children: [] },
        { id: 3, title: 'Second child', children: [] },
      ],
    }])
    expect(input).toEqual(original)
  })

  it('retains input order when sibling sort values and numeric ids tie', () => {
    expect(buildCategoryTreeOptions([
      { id: '2', parent_id: 1, title: 'First duplicate' },
      { id: 2, parent_id: '1', title: 'Second duplicate', sort: 0 },
      { id: 1, parent_id: null, title: 'Root' },
    ])[0].children.map((child) => child.title)).toEqual(['First duplicate', 'Second duplicate'])
  })

  it('keeps separate child option objects for roots whose numeric ids match', () => {
    const tree = buildCategoryTreeOptions([
      { id: 1, parent_id: null, title: 'Numeric root' },
      { id: '1', parent_id: null, title: 'String root' },
      { id: 3, parent_id: '1', title: 'Shared source child' },
    ])

    expect(tree[0].children).toEqual(tree[1].children)
    expect(tree[0].children).not.toBe(tree[1].children)
    expect(tree[0].children[0]).not.toBe(tree[1].children[0])
  })

  it('does not promote deeper descendants, missing parents or cycles into the two-level tree', () => {
    expect(buildCategoryTreeOptions([
      { id: 1, parent_id: null, title: 'Root' },
      { id: 2, parent_id: 1, title: 'Child' },
      { id: 3, parent_id: 2, title: 'Grandchild' },
      { id: 4, parent_id: 99, title: 'Missing parent' },
      { id: 5, parent_id: 6, title: 'Cycle start' },
      { id: 6, parent_id: 5, title: 'Cycle end' },
    ])).toEqual([{
      id: 1, title: 'Root', children: [{ id: 2, title: 'Child', children: [] }],
    }])
  })

  it('preserves zero-id null-parent matching and rejects NaN parent matching', () => {
    const tree = buildCategoryTreeOptions([
      { id: 0, parent_id: null, title: 'Zero root', sort: 0 },
      { id: 8, parent_id: null, title: 'Other root', sort: 1 },
      { id: 'invalid', parent_id: null, title: 'Non-numeric root', sort: 2 },
      { id: 3, parent_id: 0, title: 'Zero child', sort: 3 },
      { id: 4, parent_id: 'invalid', title: 'Non-numeric parent', sort: 4 },
    ])

    expect(tree.map((root) => [root.id, root.children.map((child) => child.id)])).toEqual([
      [0, [0, 8, 'invalid', 3]],
      [8, []],
      ['invalid', []],
    ])
  })

  it('reads parent relationships a fixed number of times instead of scanning per root', () => {
    let parentReads = 0
    const input = Array.from({ length: 40 }, (_, index) => [
      { id: index + 1, title: `Root ${index}`, parentId: null },
      { id: index + 41, title: `Child ${index}`, parentId: index + 1 },
    ]).flat().map(({ id, title, parentId }) => ({
      id,
      title,
      get parent_id() { parentReads += 1; return parentId },
    }))

    const tree = buildCategoryTreeOptions(input)

    expect(tree).toHaveLength(40)
    expect(tree.every((root) => root.children.length === 1)).toBe(true)
    expect(parentReads).toBeLessThanOrEqual(input.length * 2)
  })

  it('finds both root and child selections by normalized id', () => {
    const tree = buildCategoryTreeOptions(categories)
    expect(findCategoryTreeOption(tree, '1')?.title).toBe('Tools')
    expect(findCategoryTreeOption(tree, 4)?.title).toBe('Backend')
    expect(findCategoryTreeOption(tree, null)).toBeNull()
    expect(findCategoryTreeOption(tree, 99)).toBeNull()
    expect(getCategoryTreeOptionLabel(tree, 1)).toBe('Tools')
    expect(getCategoryTreeOptionLabel(tree, 4)).toBe('Tools / Backend')
    expect(getCategoryTreeOptionLabel(tree, 99)).toBeNull()
    expect(getCategoryTreeExpandedRootIds(tree, 4)).toEqual(new Set(['1']))
    expect(getCategoryTreeExpandedRootIds(tree, 1)).toEqual(new Set())
    expect(getCategoryTreeExpandedRootIds(tree, null)).toEqual(new Set())
  })
})
