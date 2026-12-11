import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { IncomingHttpHeaders } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { source as axeSource } from 'axe-core'
import { _electron as electron, expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'

const desktopDirectory = join(__dirname, '..')
const mainPath = join(desktopDirectory, 'out', 'main', 'index.js')

interface LaunchedApp {
  readonly app: ElectronApplication
  readonly page: Page
}

function cleanEnvironment(): Record<string, string> {
  const environment = { ...process.env }

  // A dev server or a test-only content override must not leak into this run.
  delete environment.ELECTRON_RENDERER_URL
  delete environment.BASE_CASE_CONTENT_PATH
  delete environment.BASE_CASE_TEST_PACK_PATH

  return Object.fromEntries(
    Object.entries(environment).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  )
}

async function launchApp(userDataDirectory: string): Promise<LaunchedApp> {
  const app = await electron.launch({
    args: [mainPath, `--user-data-dir=${userDataDirectory}`],
    cwd: join(desktopDirectory, '..', '..'),
    env: {
      ...cleanEnvironment(),
      BASE_CASE_LOG_LEVEL: 'warn',
    },
  })
  const page = await app.firstWindow()

  await page.waitForLoadState('domcontentloaded')
  return { app, page }
}

async function capture(page: Page, name: string): Promise<void> {
  const directory = process.env.BASE_CASE_PLAYWRIGHT_SCREENSHOTS

  if (!directory) {
    return
  }

  mkdirSync(directory, { recursive: true })
  await page.screenshot({ path: join(directory, `${name}.png`) })
}

interface AxeViolation {
  readonly id: string
  readonly help: string
  readonly impact: string | null
  readonly nodes: readonly { readonly target: readonly string[] }[]
}

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

async function seriousAxeViolations(page: Page, view: string): Promise<unknown[]> {
  const results = await page.evaluate(
    async (tags): Promise<{ violations: readonly AxeViolation[] }> => {
      const axe = (
        window as unknown as {
          axe: {
            run: (
              context: Document,
              options: unknown,
            ) => Promise<{ violations: readonly AxeViolation[] }>
          }
        }
      ).axe

      return axe.run(document, { runOnly: { type: 'tag', values: tags } })
    },
    axeTags,
  )

  return results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => ({
      view,
      id: violation.id,
      help: violation.help,
      nodes: violation.nodes.map((node) => node.target),
    }))
}

async function completeOnboarding(
  page: Page,
  language: 'python' | 'typescript' | 'java' | 'go',
  ai: 'none' | 'mock' = 'none',
): Promise<void> {
  await page.getByTestId('onboarding-start').click()
  await page.getByTestId(`onboarding-language-${language}`).click()
  await page.getByTestId('onboarding-language-next').click()
  await page.getByTestId('onboarding-goal-30').click()
  await page.getByTestId('onboarding-goal-next').click()
  await page.getByTestId(`onboarding-ai-${ai}`).click()
  await page.getByTestId('onboarding-finish').click()
  await page.getByTestId('onboarding-go-today').click()
}

test('onboards, persists the theme, searches, and reopens without onboarding', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-'))
  let first: LaunchedApp | null = null
  let second: LaunchedApp | null = null

  try {
    first = await launchApp(userDataDirectory)
    const firstPage = first.page

    // Onboarding appears only on a fresh profile.
    await expect(firstPage.getByTestId('onboarding-start')).toBeVisible()
    await firstPage.getByTestId('onboarding-start').click()

    await firstPage.getByTestId('onboarding-language-typescript').click()
    await firstPage.getByTestId('onboarding-language-next').click()

    await firstPage.getByTestId('onboarding-goal-45').click()
    await firstPage.getByTestId('onboarding-goal-next').click()

    await firstPage.getByTestId('onboarding-ai-none').click()
    await firstPage.getByTestId('onboarding-finish').click()

    await expect(firstPage.getByText("You're set.")).toBeVisible()
    await firstPage.getByTestId('onboarding-go-today').click()

    await expect(firstPage.locator('.app-shell')).toBeVisible()
    await expect(firstPage.getByRole('heading', { name: 'Today' })).toBeVisible()

    // Change the theme in Settings and wait for the persisted value to apply.
    await firstPage
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Settings' })
      .click()
    await expect(firstPage.getByRole('heading', { name: 'Settings' })).toBeVisible()

    await firstPage.getByLabel('Theme', { exact: true }).selectOption('dark')
    await expect(firstPage.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(firstPage.getByLabel('Theme', { exact: true })).toHaveValue('dark')

    // FTS search: "distinct" appears only in the statement body, not in the
    // title, slug, or patterns that the local filter matches.
    await firstPage
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Coding' })
      .click()
    await expect(firstPage.getByRole('heading', { name: 'Problem library' })).toBeVisible()

    const search = firstPage.getByRole('searchbox', { name: 'Search problems' })
    await search.fill('distinct')
    await expect(firstPage.getByRole('button', { name: /Pair Sum/ })).toBeVisible()

    await search.fill('zzzz-no-match')
    await expect(firstPage.getByRole('heading', { name: 'No matches' })).toBeVisible()

    await search.fill('')
    await expect(firstPage.getByRole('button', { name: /Pair Sum/ })).toBeVisible()

    // Filters narrow the library without losing the search box.
    await firstPage.getByLabel('Difficulty filter').selectOption('hard')
    await expect(firstPage.getByRole('button', { name: /Cargo Deadline/ })).toBeVisible()
    await firstPage.getByLabel('Difficulty filter').selectOption('easy')
    await expect(firstPage.getByRole('button', { name: /Pair Sum/ })).toBeVisible()
    await firstPage.getByLabel('Status filter').selectOption('accepted')
    await expect(firstPage.getByRole('heading', { name: 'No matches' })).toBeVisible()
    await firstPage.getByLabel('Status filter').selectOption('all')
    await firstPage.getByLabel('Difficulty filter').selectOption('all')

    // The collection filter narrows the library to the Grind 75 subset.
    await expect(
      firstPage.getByRole('button', { name: /Pair Sum/ }).locator('.tag-collection'),
    ).toHaveText(['Grind 75', '150 Essential Problems'])
    await firstPage.getByLabel('Collection filter').selectOption('core/grind75')
    await expect(firstPage.getByText(/A 75-problem core subset/)).toBeVisible()
    await expect(firstPage.getByRole('button', { name: /Pair Sum/ })).toBeVisible()
    await expect(firstPage.getByRole('button', { name: /Cargo Deadline/ })).toHaveCount(0)
    await firstPage.getByLabel('Collection filter').selectOption('all')
    await expect(firstPage.getByRole('button', { name: /Cargo Deadline/ })).toBeVisible()

    await firstPage.getByRole('button', { name: /Pair Sum/ }).click()
    await expect(firstPage.getByRole('heading', { name: 'Pair Sum', level: 2 })).toBeVisible()

    // The inspector hosts the AI panel, notes, and attempt history.
    await expect(firstPage.getByTestId('inspector')).toBeVisible()
    await expect(firstPage.getByRole('tab', { name: 'AI' })).toBeVisible()
    await expect(firstPage.getByTestId('ai-panel')).toBeVisible()
    await expect(firstPage.getByTestId('ai-disabled')).toBeVisible()

    await firstPage.getByTestId('toggle-inspector').click()
    await expect(firstPage.getByTestId('inspector')).toHaveCount(0)
    await firstPage.getByTestId('toggle-inspector').click()
    await expect(firstPage.getByTestId('inspector')).toBeVisible()

    await firstPage.getByRole('tab', { name: 'Notes' }).click()
    const notes = firstPage.getByTestId('problem-notes')
    await notes.fill('Remember the complement.')
    await expect(firstPage.getByTestId('notes-status')).toHaveText('Saved locally')
    await capture(firstPage, 'inspector-stacked')

    await first.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000)
    })
    await firstPage.waitForTimeout(300)
    await capture(firstPage, 'inspector-inline')

    await firstPage.getByRole('tab', { name: 'History' }).click()
    await expect(firstPage.getByText('No attempts yet.')).toBeVisible()

    // Relaunch with the same profile. Onboarding must not return, and the
    // onboarding choices plus the theme must survive.
    await first.app.close()
    first = null

    second = await launchApp(userDataDirectory)
    const secondPage = second.page

    await expect(secondPage.locator('.app-shell')).toBeVisible()
    await expect(secondPage.locator('.onboarding-shell')).toHaveCount(0)
    await expect(secondPage.locator('html')).toHaveAttribute('data-theme', 'dark')

    await secondPage
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Settings' })
      .click()
    await expect(secondPage.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(secondPage.getByLabel('Theme', { exact: true })).toHaveValue('dark')
    await expect(secondPage.getByLabel('Preferred language', { exact: true })).toHaveValue(
      'typescript',
    )
    await expect(secondPage.getByLabel('Daily goal', { exact: true })).toHaveValue('45')

    await secondPage
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Coding' })
      .click()
    await expect(secondPage.getByRole('heading', { name: 'Problem library' })).toBeVisible()
    await expect(secondPage.getByRole('button', { name: /Pair Sum/ })).toBeVisible()

    await secondPage.getByRole('button', { name: /Pair Sum/ }).click()
    await expect(secondPage.getByRole('heading', { name: 'Pair Sum', level: 2 })).toBeVisible()
    await secondPage.getByRole('tab', { name: 'Notes' }).click()
    await expect(secondPage.getByTestId('problem-notes')).toHaveValue('Remember the complement.')
    await capture(secondPage, 'inspector-reopened')
  } finally {
    await second?.app.close().catch(() => undefined)
    await first?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('runs the local diagnostics self-test from Settings', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-diagnostics-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'python')

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Settings' })
      .click()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()

    await page.getByTestId('run-diagnostics').click()
    const report = page.getByTestId('diagnostics-report')
    await expect(report).toBeVisible({ timeout: 15_000 })
    await expect(report.locator('.runtime-row')).toHaveCount(9)
    await expect(report).toContainText('Database')
    await expect(report).toContainText('Judge sidecar')
    await expect(report).toContainText('Language runtimes')
    await expect(page.getByTestId('diagnostics-summary')).toContainText(
      'All required checks passed.',
    )
    await capture(page, 'diagnostics')
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('adds and removes the optional extension pack from Settings', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-optional-pack-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'python')

    const openSettings = async (): Promise<void> => {
      await page
        .getByRole('navigation', { name: 'Primary' })
        .getByRole('button', { name: 'Settings' })
        .click()
      await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    }

    const openCoding = async (): Promise<void> => {
      await page
        .getByRole('navigation', { name: 'Primary' })
        .getByRole('button', { name: 'Coding' })
        .click()
      await expect(page.getByRole('heading', { name: 'Problem library' })).toBeVisible()
    }

    const collectionOption = page
      .getByLabel('Collection filter')
      .locator('option[value="neetcode150"]')

    await openSettings()
    await expect(page.getByTestId('pack-toggle-neetcode150')).toHaveText('Add')
    await openCoding()
    await expect(collectionOption).toHaveText('150 Essential Problems (62)')

    await openSettings()
    await page.getByTestId('pack-toggle-neetcode150').click()
    await expect(page.getByTestId('pack-toggle-neetcode150')).toHaveText('Remove')

    await openCoding()
    await expect(collectionOption).toHaveText('150 Essential Problems (150)')
    await page.getByLabel('Collection filter').selectOption('neetcode150')
    await expect(page.getByRole('button', { name: /Anagram Clusters/ })).toBeVisible()

    await openSettings()
    await page.getByTestId('pack-toggle-neetcode150').click()
    await expect(page.getByTestId('pack-toggle-neetcode150')).toHaveText('Add')
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('solves, submits, reviews, grades, and tags a mistake', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-review-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'python')

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Coding' })
      .click()
    await page.getByRole('button', { name: /Pair Sum/ }).click()
    await expect(page.getByRole('heading', { name: 'Pair Sum', level: 2 })).toBeVisible()

    await page.getByTestId('problem-plan').fill('Hash map from value to index. One pass.')

    const editor = page.locator('.cm-content')
    await editor.click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
    await page.keyboard.insertText(
      [
        'from typing import List',
        '',
        'class Solution:',
        '    def pairSum(self, nums: List[int], target: int) -> List[int]:',
        '        seen = {}',
        '        for index, value in enumerate(nums):',
        '            complement = target - value',
        '            if complement in seen:',
        '                return [seen[complement], index]',
        '            seen[value] = index',
        '        return []',
      ].join('\n'),
    )

    await page.getByRole('button', { name: 'Submit', exact: true }).click()
    await expect(page.getByText('Accepted', { exact: true }).first()).toBeVisible({
      timeout: 60_000,
    })

    // The submission created a new card for the review queue.
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Review' })
      .click()
    await expect(page.getByTestId('review-item').first()).toBeVisible()
    await expect(page.getByTestId('review-item').first()).toContainText('Pair Sum')

    // Review mode hides hints and solutions.
    await page.getByTestId('start-review').first().click()
    await expect(page.getByTestId('review-banner')).toBeVisible()
    await expect(
      page.getByText('Hints, common mistakes, and follow-ups are hidden during review.'),
    ).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Hints' })).toHaveCount(0)

    await page.getByRole('button', { name: 'Check review' }).click()
    await expect(page.getByText('Accepted', { exact: true }).first()).toBeVisible({
      timeout: 60_000,
    })
    await expect(page.getByTestId('review-grade-panel')).toBeVisible()

    await page.getByTestId('grade-good').click()
    await expect(page.getByTestId('review-empty')).toBeVisible()
    await expect(page.getByTestId('review-item')).toHaveCount(0)

    // History keeps the plan and the review attempt, and tags can be applied.
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Coding' })
      .click()
    await page.getByRole('button', { name: /Pair Sum/ }).click()
    await page.getByRole('tab', { name: 'History' }).click()
    await expect(page.getByTestId('attempt-row').first()).toContainText('Review')
    await expect(page.getByTestId('attempt-row').last()).toContainText(
      'Hash map from value to index.',
    )

    await page.getByTestId('edit-attempt-tags').first().click()
    await page.getByTestId('tag-picker').getByLabel('Off-by-one').check()
    await page.getByTestId('save-attempt-tags').click()

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Progress' })
      .click()
    await expect(page.getByTestId('mistake-progress')).toContainText('Off-by-one')
    const activityChart = page.getByRole('group', {
      name: 'Attempts per day for the last 14 days',
    })
    await expect(activityChart).toBeVisible()
    await expect(activityChart.locator('.activity-column')).toHaveCount(14)
    await expect(page.getByTestId('pattern-progress')).toBeVisible()
    await capture(page, 'review-progress')
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('draws, asks a follow-up, submits, and reviews the design', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-design-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'python', 'mock')

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'System Design' })
      .click()
    await expect(page.getByTestId('design-scenario').first()).toBeVisible()
    await page.getByTestId('design-scenario').first().click()
    await expect(page.getByRole('heading', { name: 'URL Shortener', level: 2 })).toBeVisible()

    await launched.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1024, 700)
    })
    await page.waitForTimeout(500)

    // Draw a rectangle on the interactive Excalidraw canvas.
    const canvas = page.locator('.excalidraw__canvas.interactive').first()
    await expect(canvas).toBeVisible()
    await page.waitForTimeout(1500)
    const box = await canvas.boundingBox()
    expect(box).not.toBeNull()
    // Select the rectangle tool through its label. The radio input itself is
    // covered by the icon, and the keyboard shortcut depends on canvas focus.
    await page.locator('label:has([data-testid="toolbar-rectangle"])').click()
    await page.waitForTimeout(300)
    // Dispatch pointer events directly: Playwright's mouse API does not reach
    // Excalidraw's pointer handlers reliably at this window size.
    await canvas.dispatchEvent('pointerdown', {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      buttons: 1,
      clientX: box!.x + 120,
      clientY: box!.y + 120,
      bubbles: true,
    })
    await canvas.dispatchEvent('pointermove', {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      buttons: 1,
      clientX: box!.x + 280,
      clientY: box!.y + 230,
      bubbles: true,
    })
    await canvas.dispatchEvent('pointerup', {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      buttons: 0,
      clientX: box!.x + 280,
      clientY: box!.y + 230,
      bubbles: true,
    })
    await page.waitForTimeout(100)

    // Leave immediately and reopen: the final scene must be flushed before the
    // workspace unmounts, not lost to a debounce timer.
    await page.getByRole('button', { name: /Back to scenarios/ }).click()
    await expect(page.getByTestId('design-scenario').first()).toBeVisible()
    await page.getByTestId('design-scenario').first().click()
    await expect(page.getByRole('heading', { name: 'URL Shortener', level: 2 })).toBeVisible()
    await expect(page.locator('.excalidraw__canvas.interactive')).toBeVisible()

    // Wait past the autosave debounce: a failed restore would repaint an empty
    // scene and overwrite the draft during this window.
    await page.waitForTimeout(2000)

    await expect
      .poll(
        async () => {
          const draft = (await page.evaluate(
            "window.baseCase.design.getDraft('core/url-shortener')",
          )) as { sceneJson: string }
          const scene = JSON.parse(draft.sceneJson || '{}') as {
            elements?: Array<{ type: string; width: number; height: number }>
          }
          const rectangle = scene.elements?.find((element) => element.type === 'rectangle')

          return {
            count: scene.elements?.length ?? 0,
            restored: Boolean(rectangle && rectangle.width > 0 && rectangle.height > 0),
          }
        },
        { timeout: 15_000 },
      )
      .toEqual({ count: 1, restored: true })

    await page.getByRole('button', { name: 'Notes', exact: true }).click()
    await page
      .getByLabel('Design notes')
      .fill('Assumption: analytics can be eventually consistent.')

    await page.getByRole('button', { name: 'Ask interviewer', exact: true }).click()
    await expect(page.getByTestId('design-interviewer')).toBeVisible()
    await page.getByTestId('design-ask-interviewer').click()
    await expect(page.getByTestId('ai-preview')).toBeVisible()
    await page.getByTestId('ai-send').click()
    await expect(page.getByTestId('design-interviewer')).toContainText(
      'What happens to redirects if the cache is unavailable?',
    )
    await page.getByRole('button', { name: 'Close interviewer' }).click()

    await page.getByTestId('submit-design').click()
    await expect(page.getByText('Submitted canvas')).toBeVisible()
    await expect(page.getByText('Expected topics')).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'Reference design: URL shortener' }),
    ).toBeVisible()
    await expect(
      page.getByText('Assumption: analytics can be eventually consistent.'),
    ).toBeVisible()

    await page.getByTestId('design-ai-review-start').click()
    await expect(page.getByTestId('ai-preview')).toBeVisible()
    await page.getByTestId('ai-send').click()
    await expect(page.getByTestId('design-ai-review-result')).toBeVisible()
    await expect(page.getByTestId('design-ai-review-result')).toContainText('promising')

    const attempts = (await page.evaluate(
      "window.baseCase.design.listAttempts('core/url-shortener')",
    )) as Array<{ aiReviewed: boolean; aiScore: number | null }>
    expect(attempts[0]?.aiReviewed).toBe(true)
    expect(attempts[0]?.aiScore).toBeGreaterThan(0)

    // The submission creates a design review card that can be graded manually.
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Review' })
      .click()
    await expect(page.getByTestId('review-item').first()).toContainText('URL Shortener')
    await page.getByTestId('grade-good').first().click()
    await expect(page.getByTestId('review-message')).toBeVisible()

    // Restart: the draft, notes, submitted attempt, and AI review survive.
    await launched.app.close()
    launched = null
    launched = await launchApp(userDataDirectory)
    const reopened = launched.page

    await reopened
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'System Design' })
      .click()
    await reopened.getByTestId('design-scenario').first().click()
    await expect(reopened.getByRole('heading', { name: 'URL Shortener', level: 2 })).toBeVisible()
    await expect(reopened.getByText('Expected topics')).toBeVisible()
    await expect(reopened.getByTestId('design-ai-review-result')).toBeVisible()
    await expect(
      reopened.getByText('Assumption: analytics can be eventually consistent.'),
    ).toBeVisible()
    await launched.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1200, 900)
    })
    await reopened.waitForTimeout(300)
    await capture(reopened, 'design-reference')
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('learns a lesson, asks for clarification, and opens linked practice', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-learn-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await page.getByTestId('onboarding-start').click()
    await page.getByTestId('onboarding-language-typescript').click()
    await page.getByTestId('onboarding-language-next').click()
    await page.getByTestId('onboarding-goal-30').click()
    await page.getByTestId('onboarding-goal-next').click()
    await page.getByTestId('onboarding-ai-mock').click()
    await page.getByTestId('onboarding-finish').click()
    await page.getByTestId('onboarding-go-today').click()

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Learn' })
      .click()
    await expect(page.getByRole('heading', { name: 'Learning library' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'In a Hurry', level: 4 })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Core Concepts', level: 4 })).toBeVisible()

    await page.getByRole('searchbox', { name: 'Search lessons' }).fill('trie')
    await page.getByRole('button', { name: /Tries/ }).click()
    await expect(page.getByRole('heading', { name: 'Tries', level: 2, exact: true })).toBeVisible()
    await expect(page.locator('.lesson-article')).toContainText('prefix tree')
    await expect(page.getByText('Complexity cheatsheet')).toBeVisible()

    await page.getByTestId('lesson-complete').click()
    await expect(page.getByTestId('lesson-complete')).toContainText('Completed')

    await page.getByTestId('lesson-ai-question').fill('Why do prefixes share nodes?')
    await page.getByTestId('lesson-ai-ask').click()
    await expect(page.getByTestId('lesson-ai-preview')).toBeVisible()
    await expect(page.getByTestId('lesson-ai-preview')).toContainText('<lesson_excerpt>')
    await page.getByTestId('lesson-ai-send').click()
    await expect(page.getByTestId('ai-result-concept')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('ai-result-concept')).toContainText('hash map')

    await page.getByRole('button', { name: /Prefix Ledger/ }).click()
    await expect(page.getByRole('heading', { name: 'Prefix Ledger', level: 2 })).toBeVisible()

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Learn' })
      .click()
    await expect(page.getByRole('button', { name: /^Tries/ })).toContainText('Complete')
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('opens related lessons from the lesson sidebar', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-related-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'python')

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Learn' })
      .click()
    await page.getByRole('searchbox', { name: 'Search lessons' }).fill('trie')
    await page.getByRole('button', { name: /Tries/ }).click()

    await expect(page.getByRole('heading', { name: 'Tries', level: 2, exact: true })).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'Algorithms that use this structure' }),
    ).toBeVisible()
    await page
      .locator('.lesson-connections')
      .getByRole('button', { name: /Bit Manipulation/ })
      .click()
    await expect(
      page.getByRole('heading', { name: 'Bit Manipulation', level: 2, exact: true }),
    ).toBeVisible()

    await expect(page.getByRole('heading', { name: 'Data structures to know first' })).toBeVisible()
    await page
      .locator('.lesson-connections')
      .getByRole('button', { name: /Hash Maps and Sets/ })
      .click()
    await expect(
      page.getByRole('heading', { name: 'Hash Maps and Sets', level: 2, exact: true }),
    ).toBeVisible()
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('renders Mermaid diagrams in lessons', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-mermaid-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'python')

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Learn' })
      .click()
    await page.getByRole('searchbox', { name: 'Search lessons' }).fill('DNS')
    await page.getByRole('button', { name: /Networking Essentials: DNS/ }).click()

    const diagrams = page.locator('.mermaid-diagram')
    await expect(diagrams).toHaveCount(2)
    await expect(diagrams.locator('svg')).toHaveCount(2)
    await expect(page.locator('.mermaid-diagram-error')).toHaveCount(0)

    await page.getByTestId('mermaid-expand').first().click()
    await expect(page.getByTestId('mermaid-dialog')).toBeVisible()
    await expect(page.getByTestId('mermaid-dialog').locator('svg')).toHaveCount(1)
    await page.getByRole('button', { name: 'Close' }).click()
    await expect(page.getByTestId('mermaid-dialog')).toHaveCount(0)
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('previews AI assistance, checks an explanation, and applies suggested tags', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-ai-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await page.getByTestId('onboarding-start').click()
    await page.getByTestId('onboarding-language-typescript').click()
    await page.getByTestId('onboarding-language-next').click()
    await page.getByTestId('onboarding-goal-30').click()
    await page.getByTestId('onboarding-goal-next').click()
    await page.getByTestId('onboarding-ai-mock').click()
    await page.getByTestId('onboarding-finish').click()
    await page.getByTestId('onboarding-go-today').click()

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Coding' })
      .click()
    await page.getByRole('button', { name: /Pair Sum/ }).click()
    await expect(page.getByRole('heading', { name: 'Pair Sum', level: 2 })).toBeVisible()

    // Every request goes through the context preview first.
    await page.getByTestId('ai-hint').click()
    await expect(page.getByTestId('ai-preview')).toBeVisible()
    await expect(page.getByTestId('ai-preview')).toContainText('input tokens')
    await expect(page.getByTestId('ai-preview')).toContainText('<user_code')

    await page.getByTestId('ai-send').click()
    await expect(page.getByTestId('ai-result-hint')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('ai-result-hint')).toContainText('hash-map')

    await page.getByTestId('ai-feedback-unhelpful').click()
    await expect(page.getByText('Saved locally. Thanks.')).toBeVisible()

    // Explain-back evaluates the learner's own words without writing the solution.
    await page
      .getByLabel('AI question')
      .fill('I scan once, store each value and its index, and check the complement first.')
    await page.getByTestId('ai-explain-back').click()
    await expect(page.getByTestId('ai-preview')).toBeVisible()
    await page.getByTestId('ai-send').click()
    await expect(page.getByTestId('ai-result-explain-back')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('ai-result-explain-back')).toContainText('partial')
    await capture(page, 'ai-explain-back')

    // A failed run enables tag suggestions. Suggestions stay user-confirmed.
    const editor = page.locator('.cm-content')
    await editor.click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
    await page.keyboard.insertText(
      [
        'class Solution {',
        '  pairSum(nums: number[], target: number): number[] {',
        '    return []',
        '  }',
        '}',
        'export { Solution }',
      ].join('\n'),
    )
    await page.getByRole('button', { name: 'Run samples' }).click()
    await expect(page.getByText('Wrong answer', { exact: true }).first()).toBeVisible({
      timeout: 60_000,
    })

    await page.getByTestId('ai-mistake-tags').click()
    await expect(page.getByTestId('ai-preview')).toBeVisible()
    await page.getByTestId('ai-send').click()
    await expect(page.getByTestId('ai-mistake-suggestions')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('ai-mistake-tag-off-by-one')).toBeChecked()
    await capture(page, 'ai-mistake-tags')
    await page.getByTestId('ai-apply-mistake-tags').click()
    await expect(page.getByTestId('ai-mistake-suggestions')).toContainText('Applied to the latest')

    await page.getByRole('tab', { name: 'History' }).click()
    await page.getByTestId('edit-attempt-tags').first().click()
    await expect(
      page.getByTestId('tag-picker').getByLabel('Off-by-one', { exact: true }),
    ).toBeChecked()
    await capture(page, 'ai-hint')
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('runs a linked-list problem from the expanded content set', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-list-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'typescript')

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Coding' })
      .click()
    await page.getByRole('searchbox', { name: 'Search problems' }).fill('Reverse Chain')
    await page.getByRole('button', { name: /Reverse Chain/ }).click()
    await expect(page.getByRole('heading', { name: 'Reverse Chain', level: 2 })).toBeVisible()

    const editor = page.locator('.cm-content')
    await editor.click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
    await page.keyboard.insertText(
      [
        'class Solution {',
        '  reverseChain(head: ListNode | null): ListNode | null {',
        '    let previous: ListNode | null = null',
        '    let current = head',
        '    while (current) {',
        '      const following = current.next',
        '      current.next = previous',
        '      previous = current',
        '      current = following',
        '    }',
        '    return previous',
        '  }',
        '}',
        'export { Solution }',
      ].join('\n'),
    )

    await page.getByRole('button', { name: 'Run samples' }).click()
    await expect(page.getByText('Accepted', { exact: true }).first()).toBeVisible({
      timeout: 60_000,
    })
    await capture(page, 'linked-list')
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('runs a Java solution through the judge', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-java-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'java')

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Coding' })
      .click()
    await page.getByRole('button', { name: /Pair Sum/ }).click()
    await expect(page.getByRole('heading', { name: 'Pair Sum', level: 2 })).toBeVisible()
    await expect(page.locator('.cm-content')).toContainText('public class Solution')

    const editor = page.locator('.cm-content')
    await editor.click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
    await page.keyboard.insertText(
      [
        'import java.util.*;',
        '',
        'public class Solution {',
        '    public int[] pairSum(int[] nums, int target) {',
        '        Map<Integer, Integer> seen = new HashMap<>();',
        '        for (int index = 0; index < nums.length; index += 1) {',
        '            Integer first = seen.get(target - nums[index]);',
        '            if (first != null) {',
        '                return new int[] { first, index };',
        '            }',
        '            seen.put(nums[index], index);',
        '        }',
        '        return new int[0];',
        '    }',
        '}',
      ].join('\n'),
    )

    await page.getByRole('button', { name: 'Run samples' }).click()
    await expect(page.getByText('Accepted', { exact: true }).first()).toBeVisible({
      timeout: 60_000,
    })
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('runs a Go solution through the judge', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-go-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'go')

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Coding' })
      .click()
    await page.getByRole('button', { name: /Pair Sum/ }).click()
    await expect(page.getByRole('heading', { name: 'Pair Sum', level: 2 })).toBeVisible()
    await expect(page.locator('.cm-content')).toContainText('package main')

    const editor = page.locator('.cm-content')
    await editor.click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
    await page.keyboard.insertText(
      [
        'package main',
        '',
        'type Solution struct{}',
        '',
        'func (s *Solution) pairSum(nums []int, target int) []int {',
        '\tseen := map[int]int{}',
        '\tfor index, value := range nums {',
        '\t\tif first, ok := seen[target-value]; ok {',
        '\t\t\treturn []int{first, index}',
        '\t\t}',
        '\t\tseen[value] = index',
        '\t}',
        '\treturn []int{}',
        '}',
      ].join('\n'),
    )

    await page.getByRole('button', { name: 'Run samples' }).click()
    await expect(page.getByText('Accepted', { exact: true }).first()).toBeVisible({
      timeout: 60_000,
    })
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('searches the offline reference and inserts an example', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-reference-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'python')

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Reference' })
      .click()
    await expect(page.getByRole('heading', { name: 'Reference library' })).toBeVisible()

    await page.getByRole('searchbox', { name: 'Search reference' }).fill('variable declaration')
    await expect(page.getByRole('button', { name: /Variables and assignment/ })).toBeVisible()

    await page.getByRole('searchbox', { name: 'Search reference' }).fill('priority queue')
    await page.getByRole('button', { name: /heapq: min-heap and max-heap/ }).click()
    await expect(page.getByRole('heading', { name: 'heapq: min-heap and max-heap' })).toBeVisible()
    await expect(page.getByText('O(log n) push/pop')).toBeVisible()

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Coding' })
      .click()
    await page.getByRole('button', { name: /Pair Sum/ }).click()
    await expect(page.locator('.editor-toolbar')).toBeVisible()
    await page.keyboard.press('F1')
    await expect(page.getByRole('tab', { name: 'Reference' })).toHaveAttribute(
      'aria-selected',
      'true',
    )

    await page.getByRole('searchbox', { name: 'Search reference' }).fill('dict.get')
    await page.getByRole('button', { name: /dict.get/ }).click()
    await page.getByRole('button', { name: 'Insert into editor' }).click()
    await expect(page.locator('.cm-content')).toContainText('counts.get(word, 0) + 1')

    await page.locator('.cm-content').getByText('get', { exact: true }).first().hover()
    await expect(page.locator('.cm-reference-tooltip')).toBeVisible()
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('configures custom provider headers and pastes an API key', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-provider-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'python')
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Settings' })
      .click()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()

    await expect(page.getByLabel('AI provider')).toBeEnabled()
    await page.getByLabel('AI provider').selectOption('openai-compatible')
    await page.getByLabel('Base URL').fill('http://127.0.0.1:9/v1')
    await page.getByLabel('Model').fill('opencode-test')

    await launched.app.evaluate(({ clipboard }) => clipboard.writeText('sk-paste-test'))
    await page.getByTestId('paste-api-key').click()
    await expect(page.getByLabel('API key')).toHaveValue('sk-paste-test')

    // Native paste must work as well as the button.
    await page.getByLabel('API key').fill('')
    await page.getByLabel('API key').click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V')
    await expect(page.getByLabel('API key')).toHaveValue('sk-paste-test')

    await page
      .getByTestId('ai-custom-headers')
      .fill(JSON.stringify({ 'x-opencode-session': 'session-123' }))
    await page.getByRole('button', { name: 'Save provider' }).click()
    await expect(page.getByText('AI provider saved.', { exact: true })).toBeVisible()

    const status = (await page.evaluate('window.baseCase.ai.getStatus()')) as {
      hasKey: boolean
      headers: Readonly<Record<string, string>>
    }
    expect(status.hasKey).toBe(true)
    expect(status.headers).toEqual({ 'x-opencode-session': 'session-123' })

    await page.getByTestId('ai-custom-headers').fill('[]')
    await page.getByRole('button', { name: 'Save provider' }).click()
    await expect(page.getByText('Could not save the AI provider')).toBeVisible()
    await expect(page.getByText(/Custom headers must be a JSON object/)).toBeVisible()
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('loads and selects a model from the provider models endpoint', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-models-'))
  const requests: { url?: string; headers: IncomingHttpHeaders }[] = []
  const server = createServer((request, response) => {
    requests.push({ url: request.url, headers: request.headers })
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(
      JSON.stringify({
        object: 'list',
        data: [{ id: 'local-model' }, { id: 'gpt-4o-mini' }],
      }),
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()

  if (!address || typeof address === 'string') {
    throw new Error('Could not bind the model list server.')
  }

  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'python')
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Settings' })
      .click()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()

    await page.getByLabel('AI provider').selectOption('openai-compatible')
    await page.getByLabel('Base URL').fill(`http://127.0.0.1:${address.port}/v1`)
    await page
      .getByTestId('ai-custom-headers')
      .fill(JSON.stringify({ 'x-opencode-session': 'session-123' }))

    await page.getByTestId('ai-load-models').click()
    await expect(page.getByTestId('ai-model-status')).toContainText('Loaded 2 models')
    await expect(page.locator('#ai-model-options option')).toHaveCount(2)

    await page.getByLabel('Model').fill('local-model')
    await expect(page.getByLabel('Model')).toHaveValue('local-model')

    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toBe('/v1/models')
    expect(requests[0]?.headers['x-opencode-session']).toBe('session-123')
  } finally {
    await launched?.app.close().catch(() => undefined)
    await new Promise<void>((resolve) => {
      server.close(() => resolve())
    })
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('autocompletes TypeScript members, indents with Tab, and flags syntax errors', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-editor-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'typescript')

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Coding' })
      .click()
    await page.getByRole('button', { name: /Pair Sum/ }).click()
    await expect(page.getByRole('heading', { name: 'Pair Sum', level: 2 })).toBeVisible()

    const editor = page.locator('.cm-content')
    await editor.click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
    await page.keyboard.insertText('const myMap = new Map<string, number>()\nmyMap.')

    const completion = page.locator('.cm-tooltip-autocomplete')
    await expect(completion).toBeVisible()
    await expect(completion).toContainText('get')
    await expect(completion).toContainText('set')
    await expect(completion).toContainText('size')
    await page.keyboard.press('Escape')

    // Tab indents instead of moving focus out of the editor.
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
    await page.keyboard.insertText('const value = 1')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    await expect(page.locator('.cm-line').nth(1)).toContainText(/^\s{2,}/)
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.cm-editor')))).toBe(
      true,
    )

    // A malformed expression gets a visible lint marker, not silent highlighting.
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
    await page.keyboard.insertText('function broken( {')
    await expect(page.locator('.cm-lintRange-error').first()).toBeVisible({ timeout: 5_000 })
    await capture(page, 'editor-diagnostics')

    // Python gets the same member suggestions and syntax linting.
    await page.getByRole('button', { name: 'Python', exact: true }).click()
    await editor.click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
    await page.keyboard.insertText('items = []\nitems.')
    await expect(completion).toBeVisible()
    await expect(completion).toContainText('append')
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('uses the available width on large windows', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-layout-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await completeOnboarding(page, 'python')
    await launched.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000)
    })
    await page.waitForTimeout(300)

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Coding' })
      .click()
    await expect(page.getByRole('heading', { name: 'Problem library' })).toBeVisible()

    const layout = await page.evaluate(() => {
      const content = document.querySelector('.content') as HTMLElement | null
      return content
        ? {
            maxWidth: getComputedStyle(content).maxWidth,
            width: content.getBoundingClientRect().width,
          }
        : null
    })
    expect(layout?.maxWidth).toBe('none')
    expect(layout?.width ?? 0).toBeGreaterThan(1200)

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'System Design' })
      .click()
    await page.getByTestId('design-scenario').first().click()
    const canvas = page.locator('.excalidraw__canvas.interactive').first()
    await expect(canvas).toBeVisible()
    const canvasHeight = await page
      .locator('.design-canvas')
      .evaluate((element) => element.getBoundingClientRect().height)
    expect(canvasHeight).toBeGreaterThan(550)
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('has no serious accessibility violations in the main views', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-a11y-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await page.emulateMedia({ colorScheme: 'light' })
    await page.addInitScript({ content: axeSource })
    await page.reload()
    await page.waitForLoadState('domcontentloaded')
    await completeOnboarding(page, 'python')
    await page.waitForFunction(() => Boolean((window as unknown as { axe?: unknown }).axe))

    // Keyboard users can reach the workspace without tabbing through the sidebar.
    // Focus the link directly: CI window activation can make a bare Tab press
    // land outside the renderer even though the link itself is the first stop.
    const skipLink = page.getByRole('link', { name: 'Skip to main content' })
    await skipLink.focus()
    await expect(skipLink).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('#main-content')).toBeFocused()

    // Match the minimum supported window so canvas controls are not hidden by a
    // larger local display.
    await launched.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1024, 700)
    })
    await page.waitForTimeout(300)

    const views: readonly { nav: string; title: string }[] = [
      { nav: 'Today', title: 'Today' },
      { nav: 'Learn', title: 'Learn the fundamentals' },
      { nav: 'Coding', title: 'Coding' },
      { nav: 'System Design', title: 'System Design' },
      { nav: 'Review', title: 'Review' },
      { nav: 'Progress', title: 'Progress' },
      { nav: 'Settings', title: 'Settings' },
    ]
    const findings: unknown[] = []

    for (const view of views) {
      await page
        .getByRole('navigation', { name: 'Primary' })
        .getByRole('button', { name: view.nav })
        .click()
      await expect(page.getByRole('heading', { name: view.title, level: 1 })).toBeVisible()
      findings.push(...(await seriousAxeViolations(page, view.title)))

      if (view.nav === 'Learn') {
        await page.getByTestId('lesson-row').first().click()
        await expect(page.locator('.lesson-article')).toBeVisible()
        findings.push(...(await seriousAxeViolations(page, 'Lesson detail')))
      }

      if (view.nav === 'System Design') {
        await page.getByTestId('design-scenario').first().click()
        await expect(page.locator('.excalidraw__canvas.interactive')).toBeVisible()
        findings.push(...(await seriousAxeViolations(page, 'Design scenario canvas')))
      }
    }

    expect(findings).toEqual([])
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})

test('audits onboarding, the command palette, forced colors, and reduced motion', async () => {
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'base-case-playwright-a11y-modes-'))
  let launched: LaunchedApp | null = null

  try {
    launched = await launchApp(userDataDirectory)
    const page = launched.page

    await page.emulateMedia({ colorScheme: 'light' })
    await page.addInitScript({ content: axeSource })
    await page.reload()
    await page.waitForLoadState('domcontentloaded')
    await page.waitForFunction(() => Boolean((window as unknown as { axe?: unknown }).axe))
    const findings: unknown[] = []

    await expect(page.getByTestId('onboarding-start')).toBeVisible()
    findings.push(...(await seriousAxeViolations(page, 'Onboarding welcome')))
    await page.getByTestId('onboarding-start').click()
    findings.push(...(await seriousAxeViolations(page, 'Onboarding language')))

    await page.getByTestId('onboarding-language-python').click()
    await page.getByTestId('onboarding-language-next').click()
    await page.getByTestId('onboarding-goal-30').click()
    await page.getByTestId('onboarding-goal-next').click()
    findings.push(...(await seriousAxeViolations(page, 'Onboarding AI')))
    await page.getByTestId('onboarding-ai-none').click()
    await page.getByTestId('onboarding-finish').click()
    findings.push(...(await seriousAxeViolations(page, 'Onboarding summary')))
    await page.getByTestId('onboarding-go-today').click()

    await page.getByRole('button', { name: /commands$/ }).click()
    await expect(page.locator('.command-palette')).toBeVisible()
    findings.push(...(await seriousAxeViolations(page, 'Command palette')))
    await page.keyboard.press('Escape')

    await page.emulateMedia({
      colorScheme: 'light',
      forcedColors: 'active',
      reducedMotion: 'reduce',
    })
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Coding' })
      .click()
    await expect(page.getByRole('heading', { name: 'Problem library' })).toBeVisible()
    findings.push(...(await seriousAxeViolations(page, 'Coding forced colors')))

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('button', { name: 'Progress' })
      .click()
    await expect(page.getByRole('heading', { name: 'Activity' })).toBeVisible()
    findings.push(...(await seriousAxeViolations(page, 'Progress forced colors')))

    const animationDurations = await page.evaluate(() =>
      [...document.querySelectorAll('.nav-item')].map((element) =>
        Number.parseFloat(getComputedStyle(element).transitionDuration),
      ),
    )

    expect(findings).toEqual([])
    expect(animationDurations.length).toBeGreaterThan(0)
    expect(animationDurations.every((duration) => duration <= 0.001)).toBe(true)
  } finally {
    await launched?.app.close().catch(() => undefined)
    rmSync(userDataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
})
