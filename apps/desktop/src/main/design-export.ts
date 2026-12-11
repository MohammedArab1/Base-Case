import type { DesignAttemptDetail, DesignScenarioDetail } from '../shared/types'

function escapeCell(value: string): string {
  return value.replaceAll('|', '\\|').replace(/\r?\n/g, ' ').trim()
}

/** Renders a portable Markdown summary of a submitted design attempt. */
export function renderDesignAttemptMarkdown(
  scenario: DesignScenarioDetail,
  attempt: DesignAttemptDetail,
): string {
  const lines: string[] = [
    `# ${scenario.title} — design attempt`,
    '',
    `- Date: ${new Date(attempt.createdAt).toLocaleString()}`,
    `- Difficulty: ${scenario.difficulty}`,
    `- Tags: ${scenario.tags.join(', ') || '—'}`,
    '',
    '## Prompt',
    '',
    scenario.prompt.trim(),
    '',
    '## Notes',
    '',
    attempt.notes.text.trim() || '_Not filled in._',
  ]

  const review = attempt.aiReview?.review

  if (review) {
    lines.push(
      '',
      '## AI review',
      '',
      `- Verdict: ${review.verdict}`,
      '',
      review.summary,
      '',
      '| Dimension | AI estimate | Evidence | Next step |',
      '| --- | --- | --- | --- |',
    )

    for (const dimension of review.dimensions) {
      lines.push(
        `| ${escapeCell(dimension.name)} | ${dimension.score} / 4 | ${escapeCell(
          dimension.evidence,
        )} | ${escapeCell(dimension.nextStep)} |`,
      )
    }

    if (review.strengths.length > 0) {
      lines.push('', '### Strengths', '', ...review.strengths.map((item) => `- ${item}`))
    }

    if (review.gaps.length > 0) {
      lines.push('', '### Gaps', '', ...review.gaps.map((item) => `- ${item}`))
    }

    if (review.followUpQuestions.length > 0) {
      lines.push(
        '',
        '### Follow-up questions',
        '',
        ...review.followUpQuestions.map((item) => `- ${item}`),
      )
    }
  } else if (attempt.aiReview) {
    lines.push('', '## AI review', '', '_The AI response could not be parsed into a review._')

    if (attempt.aiReview.warning) {
      lines.push('', attempt.aiReview.warning)
    }
  }

  lines.push('', '## Reference', '', scenario.reference.markdown.trim(), '')

  return lines.join('\n')
}
