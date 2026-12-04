import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => process.cwd(),
  },
}))

import { ContentRepository } from './content'

const temporaryRoots: string[] = []

afterEach(async () => {
  delete process.env.BASE_CASE_CONTENT_PATH

  await Promise.all(
    temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  )
})

async function createContentRoot(optional: boolean): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'base-case-content-'))
  temporaryRoots.push(root)
  process.env.BASE_CASE_CONTENT_PATH = root

  await writePack(join(root, 'packs', 'core'), 'core', false)
  await writePack(join(root, 'packs', 'extra'), 'extra', optional)

  return root
}

async function writePack(directory: string, id: string, optional: boolean): Promise<void> {
  await mkdir(directory, { recursive: true })
  await writeFile(
    join(directory, 'pack.json'),
    JSON.stringify({
      schemaVersion: 1,
      id,
      name: id === 'core' ? 'Core' : 'Extra',
      version: '0.1.0',
      license: 'CC-BY-SA-4.0',
      attribution: 'Test content.',
      optional,
      problems: [],
      designs: [],
    }),
  )
}

describe('ContentRepository optional bundles', () => {
  it('lists optional packs as disabled until they are enabled', async () => {
    await createContentRoot(true)
    const content = new ContentRepository()

    await content.initialize()

    expect(content.listPacks().map((pack) => [pack.id, pack.optional, pack.enabled])).toEqual([
      ['core', false, true],
      ['extra', true, false],
    ])
  })

  it('loads an optional pack when its id is enabled', async () => {
    await createContentRoot(true)
    const content = new ContentRepository()

    await content.initialize(undefined, ['extra'])

    expect(content.listPacks().map((pack) => [pack.id, pack.enabled])).toEqual([
      ['core', true],
      ['extra', true],
    ])
  })

  it('keeps non-optional packs on regardless of the enabled list', async () => {
    await createContentRoot(false)
    const content = new ContentRepository()

    await content.initialize()

    expect(content.listPacks().map((pack) => [pack.id, pack.enabled])).toEqual([
      ['core', true],
      ['extra', true],
    ])
  })

  it('generates a Java starter from the problem signature', async () => {
    process.env.BASE_CASE_CONTENT_PATH = fileURLToPath(
      new URL('../../../../content', import.meta.url),
    )
    const content = new ContentRepository()

    await content.initialize()
    const problem = content.getProblem('core/pair-sum')

    expect(problem.languageTemplates.java).toContain('import java.util.*;')
    expect(problem.languageTemplates.java).toContain('public class Solution {')
    expect(problem.languageTemplates.java).toContain(
      'public int[] pairSum(int[] nums, int target) {',
    )
    expect(problem.languageTemplates.java).toContain('return new int[0];')

    const voidProblem = content.getProblem('core/color-sort')
    expect(voidProblem.languageTemplates.java).toContain('public void sortColors(int[] nums) {')
    expect(voidProblem.languageTemplates.java).not.toContain('return')

    const treeProblem = content.getProblem('core/tree-depth')
    expect(treeProblem.languageTemplates.java).toContain('public int maxDepth(TreeNode root) {')

    const listProblem = content.getProblem('core/reverse-chain')
    expect(listProblem.languageTemplates.java).toContain(
      'public ListNode reverseChain(ListNode head) {',
    )
    expect(listProblem.languageTemplates.java).toContain('return null;')
  }, 60_000)

  it('generates a Go starter from the problem signature', async () => {
    process.env.BASE_CASE_CONTENT_PATH = fileURLToPath(
      new URL('../../../../content', import.meta.url),
    )
    const content = new ContentRepository()

    await content.initialize()
    const problem = content.getProblem('core/pair-sum')

    expect(problem.languageTemplates.go).toContain('package main')
    expect(problem.languageTemplates.go).toContain('type Solution struct{}')
    expect(problem.languageTemplates.go).toContain(
      'func (s *Solution) pairSum(nums []int, target int) []int {',
    )
    expect(problem.languageTemplates.go).toContain('return []int{}')

    const voidProblem = content.getProblem('core/color-sort')
    expect(voidProblem.languageTemplates.go).toContain(
      'func (s *Solution) sortColors(nums []int) {',
    )

    const treeProblem = content.getProblem('core/tree-depth')
    expect(treeProblem.languageTemplates.go).toContain(
      'func (s *Solution) maxDepth(root *TreeNode) int {',
    )

    const listProblem = content.getProblem('core/reverse-chain')
    expect(listProblem.languageTemplates.go).toContain(
      'func (s *Solution) reverseChain(head *ListNode) *ListNode {',
    )
    expect(listProblem.languageTemplates.go).toContain('return nil')
  }, 60_000)

  it('merges the core and extension study-list collection when enabled', async () => {
    process.env.BASE_CASE_CONTENT_PATH = fileURLToPath(
      new URL('../../../../content', import.meta.url),
    )
    const content = new ContentRepository()

    await content.initialize(undefined, [])
    expect(content.listProblems()).toHaveLength(81)
    expect(
      content.listCollections().find((collection) => collection.id === 'neetcode150')?.problemCount,
    ).toBe(62)

    await content.initialize(undefined, ['neetcode150'])
    expect(content.listProblems()).toHaveLength(169)
    expect(
      content.listCollections().find((collection) => collection.id === 'neetcode150')?.problemCount,
    ).toBe(150)
    expect(
      content.listProblems().filter((problem) => problem.collections.includes('neetcode150')),
    ).toHaveLength(150)

    const lessons = content.listLessons()
    const systemDesign = lessons.filter((lesson) => lesson.category === 'system-design')

    expect(lessons).toHaveLength(60)
    expect(systemDesign).toHaveLength(38)
    expect([...new Set(systemDesign.map((lesson) => lesson.section))]).toEqual([
      'In a Hurry',
      'Core Concepts',
      'Key Technologies',
      'Common Patterns',
      'Question Breakdowns',
      'Advanced Topics',
      'In the Wild',
    ])
  }, 60_000)
})
