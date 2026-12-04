import { useEffect, useRef } from 'react'
import type { JSX } from 'react'
import { basicSetup } from 'codemirror'
import { Compartment, EditorState, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, hoverTooltip, keymap } from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import type { CompletionSource } from '@codemirror/autocomplete'
import { indentWithTab } from '@codemirror/commands'
import { linter, lintGutter } from '@codemirror/lint'
import {
  javascript,
  javascriptLanguage,
  localCompletionSource,
  scopeCompletionSource,
} from '@codemirror/lang-javascript'
import { java } from '@codemirror/lang-java'
import { go } from '@codemirror/lang-go'
import {
  globalCompletion,
  localCompletionSource as pythonLocalCompletionSource,
  python,
  pythonLanguage,
} from '@codemirror/lang-python'
import { oneDark } from '@codemirror/theme-one-dark'
import type { Language, ReferenceSummary } from '../../../shared/types'
import { useSettings } from '../settings'
import { javascriptMemberCompletions, pythonMemberCompletions } from './editor-completions'
import { syntaxDiagnostics } from './editor-syntax'

function fontSizeTheme(size: number): ReturnType<typeof EditorView.theme> {
  return EditorView.theme({
    '&': {
      fontSize: `${size}px`,
    },
  })
}

const setErrorLine = StateEffect.define<number | null>()

const errorLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    let next = decorations.map(transaction.changes)

    for (const effect of transaction.effects) {
      if (!effect.is(setErrorLine)) {
        continue
      }

      if (effect.value === null) {
        next = Decoration.none
        continue
      }

      const lineNumber = Math.min(Math.max(1, effect.value), transaction.state.doc.lines)
      const line = transaction.state.doc.line(lineNumber)
      next = Decoration.set([Decoration.line({ class: 'cm-error-line' }).range(line.from)])
    }

    return next
  },
  provide: (field) => EditorView.decorations.from(field),
})

function referenceDocsKey(value: string): string {
  return value.replace(/^\./, '').toLowerCase()
}

function enrichCompletionSource(
  source: CompletionSource,
  docs: () => ReadonlyMap<string, ReferenceSummary>,
): CompletionSource {
  return async (context) => {
    const result = await source(context)

    if (!result) {
      return null
    }

    const lookup = docs()
    return {
      ...result,
      options: result.options.map((option) => {
        const entry =
          lookup.get(referenceDocsKey(option.label)) ??
          lookup.get(referenceDocsKey(option.label.split('.').at(-1) ?? option.label))

        if (!entry || option.info) {
          return option
        }

        return {
          ...option,
          info: `${entry.symbol}\n\n${entry.summary}`,
        }
      }),
    }
  }
}

function referenceCompletionSource(language: Language): CompletionSource {
  return async (context) => {
    if (!context.explicit || typeof window === 'undefined' || !window.baseCase?.reference) {
      return null
    }

    const word = context.matchBefore(/[\w.$]+/)

    if (!word || word.from === word.to) {
      return null
    }

    const entries = await window.baseCase.reference.search(word.text, language)
    if (entries.length === 0) {
      return null
    }

    return {
      from: word.from,
      options: entries.slice(0, 8).map((entry) => ({
        label: entry.symbol.split('.').at(-1) ?? entry.symbol,
        detail: entry.kind,
        info: `${entry.symbol}\n\n${entry.summary}`,
        type: 'text' as const,
        apply: entry.symbol.split('.').at(-1) ?? entry.symbol,
      })),
      validFor: /[\w.$]*/,
    }
  }
}

interface HoverWord {
  readonly from: number
  readonly to: number
  readonly bare: string
  readonly qualified: string
}

function identifierBefore(text: string, end: number): number | null {
  let start = end

  while (start > 0 && /[\w$]/.test(text[start - 1] ?? '')) {
    start -= 1
  }
  return start === end ? null : start
}

function wordAt(view: EditorView, pos: number): HoverWord | null {
  const line = view.state.doc.lineAt(pos)
  const offset = pos - line.from
  const text = line.text
  let start = offset
  let end = offset

  while (start > 0 && /[\w$]/.test(text[start - 1] ?? '')) {
    start -= 1
  }
  while (end < text.length && /[\w$]/.test(text[end] ?? '')) {
    end += 1
  }
  if (start === end) {
    return null
  }

  let qualifiedStart = start
  for (let depth = 0; depth < 2; depth += 1) {
    if (qualifiedStart === 0 || text[qualifiedStart - 1] !== '.') {
      break
    }

    const qualifierStart = identifierBefore(text, qualifiedStart - 1)
    if (qualifierStart === null) {
      break
    }
    qualifiedStart = qualifierStart
  }

  return {
    from: line.from + start,
    to: line.from + end,
    bare: text.slice(start, end),
    qualified: text.slice(qualifiedStart, end),
  }
}

function importHints(view: EditorView): ReadonlySet<string> {
  const text = view.state.doc.toString()
  const hints = new Set<string>()

  for (const match of text.matchAll(/["']([A-Za-z0-9_./@-]+)["']/g)) {
    const importPath = match[1] ?? ''
    const segments = importPath.split('/').filter(Boolean)

    for (const segment of segments) {
      hints.add(segment)
    }
  }

  for (const match of text.matchAll(/^\s*(?:import|from)\s+([A-Za-z_][\w.]*)/gm)) {
    for (const segment of (match[1] ?? '').split('.')) {
      if (segment) {
        hints.add(segment)
      }
    }
  }

  return hints
}

function referenceScore(
  entry: ReferenceSummary,
  qualified: string,
  bare: string,
  imports: ReadonlySet<string>,
): number {
  const symbol = entry.symbol.toLowerCase()
  const qualifiedLower = qualified.toLowerCase()
  const bareLower = bare.toLowerCase()

  let score = 4

  if (!symbol.includes('.')) {
    score = 5
  } else if (symbol === qualifiedLower) {
    score = 0
  } else if (symbol.endsWith(`.${qualifiedLower}`)) {
    score = 1
  } else if (symbol === bareLower) {
    score = 2
  } else if (symbol.endsWith(`.${bareLower}`)) {
    score = 3
  }

  const packageName = symbol.split('.')[0] ?? ''
  if (packageName && imports.has(packageName)) {
    score -= 2
  }
  return score
}

function pickReference(
  entries: readonly ReferenceSummary[],
  qualified: string,
  bare: string,
  imports: ReadonlySet<string>,
): ReferenceSummary | undefined {
  return [...entries].sort((left, right) => {
    const score =
      referenceScore(left, qualified, bare, imports) -
      referenceScore(right, qualified, bare, imports)
    if (score !== 0) {
      return score
    }

    const symbolLength = left.symbol.length - right.symbol.length
    if (symbolLength !== 0) {
      return symbolLength
    }

    const idLength = left.id.length - right.id.length
    if (idLength !== 0) {
      return idLength
    }

    return left.symbol.localeCompare(right.symbol)
  })[0]
}

function referenceHover(language: Language): ReturnType<typeof hoverTooltip> {
  return hoverTooltip(async (view, pos) => {
    if (typeof window === 'undefined' || !window.baseCase?.reference) {
      return null
    }

    const word = wordAt(view, pos)
    if (!word || word.bare.length < 2) {
      return null
    }

    const [qualifiedEntries, bareEntries] = await Promise.all([
      word.qualified === word.bare
        ? Promise.resolve([] as ReferenceSummary[])
        : window.baseCase.reference.search(word.qualified, language),
      window.baseCase.reference.search(word.bare, language),
    ])

    const seen = new Set<string>()
    const candidates = [...qualifiedEntries, ...bareEntries].filter((entry) => {
      if (seen.has(entry.id)) {
        return false
      }
      seen.add(entry.id)
      return true
    })
    const entry = pickReference(candidates, word.qualified, word.bare, importHints(view))
    if (!entry) {
      return null
    }

    const detail = await window.baseCase.reference.get(entry.id)

    return {
      pos: word.from,
      end: word.to,
      above: false,
      create() {
        const dom = document.createElement('div')
        dom.className = 'cm-reference-tooltip'

        const heading = document.createElement('strong')
        heading.textContent = detail.title
        const symbol = document.createElement('code')
        symbol.textContent = detail.symbol
        const summary = document.createElement('p')
        summary.textContent = detail.summary
        const hint = document.createElement('span')
        hint.textContent = `${detail.kind} · ${detail.version}`

        dom.append(heading, symbol, summary, hint)
        return { dom }
      },
    }
  })
}

interface CodeEditorProps {
  readonly value: string
  readonly language: Language
  readonly onChange: (value: string) => void
  readonly ariaLabel?: string
  readonly errorLine?: number | null
}

export function CodeEditor({
  value,
  language,
  onChange,
  ariaLabel = 'Code editor',
  errorLine = null,
}: CodeEditorProps): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  const { settings } = useSettings()
  const editorSettings = settings.editor
  const settingsRef = useRef(editorSettings)
  const tabSizeCompartment = useRef(new Compartment()).current
  const fontSizeCompartment = useRef(new Compartment()).current
  const wrapCompartment = useRef(new Compartment()).current
  const referenceDocs = useRef<ReadonlyMap<string, ReferenceSummary>>(new Map())

  settingsRef.current = editorSettings

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    if (typeof window === 'undefined' || !window.baseCase?.reference) {
      return
    }

    let cancelled = false
    void window.baseCase.reference
      .list(language)
      .then((entries) => {
        if (cancelled) {
          return
        }

        const lookup = new Map<string, ReferenceSummary>()
        for (const entry of entries) {
          const names = [entry.symbol, entry.symbol.split('.').at(-1) ?? entry.symbol]
          for (const name of names) {
            const key = referenceDocsKey(name)
            if (!lookup.has(key)) {
              lookup.set(key, entry)
            }
          }
        }
        referenceDocs.current = lookup
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [language])

  useEffect(() => {
    if (!host.current) {
      return
    }

    const languageExtensions =
      language === 'python'
        ? [
            python(),
            pythonLanguage.data.of({
              autocomplete: enrichCompletionSource(
                pythonMemberCompletions,
                () => referenceDocs.current,
              ),
            }),
            pythonLanguage.data.of({ autocomplete: pythonLocalCompletionSource }),
            EditorState.languageData.of(() => [
              { autocomplete: referenceCompletionSource(language) },
            ]),
            pythonLanguage.data.of({ autocomplete: globalCompletion }),
          ]
        : language === 'java'
          ? [
              java(),
              EditorState.languageData.of(() => [
                { autocomplete: referenceCompletionSource(language) },
              ]),
            ]
          : language === 'go'
            ? [
                go(),
                EditorState.languageData.of(() => [
                  { autocomplete: referenceCompletionSource(language) },
                ]),
              ]
            : [
                javascript({ typescript: true }),
                javascriptLanguage.data.of({
                  autocomplete: enrichCompletionSource(
                    javascriptMemberCompletions,
                    () => referenceDocs.current,
                  ),
                }),
                javascriptLanguage.data.of({ autocomplete: localCompletionSource }),
                EditorState.languageData.of(() => [
                  { autocomplete: referenceCompletionSource(language) },
                ]),
                javascriptLanguage.data.of({ autocomplete: scopeCompletionSource(globalThis) }),
              ]

    const view = new EditorView({
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          languageExtensions,
          referenceHover(language),
          oneDark,
          keymap.of([indentWithTab]),
          linter(syntaxDiagnostics, { delay: 250 }),
          lintGutter(),
          errorLineField,
          tabSizeCompartment.of(EditorState.tabSize.of(settingsRef.current.tabSize)),
          fontSizeCompartment.of(fontSizeTheme(settingsRef.current.fontSize)),
          wrapCompartment.of(settingsRef.current.wordWrap ? EditorView.lineWrapping : []),
          EditorView.contentAttributes.of({ 'aria-label': ariaLabel }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              onChangeRef.current(update.state.doc.toString())
            }
          }),
          EditorView.theme({
            '&': {
              height: '100%',
            },
            '.cm-scroller': {
              fontFamily:
                "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
              lineHeight: '1.6',
            },
            '.cm-content': {
              padding: '12px 0',
            },
            '.cm-gutters': {
              backgroundColor: 'transparent',
              borderRight: '1px solid var(--border)',
            },
            '.cm-error-line': {
              backgroundColor: 'color-mix(in srgb, var(--danger) 18%, transparent)',
            },
          }),
        ],
      }),
      parent: host.current,
    })

    viewRef.current = view

    return () => {
      viewRef.current = null
      view.destroy()
    }
    // The editor owns its document after mount. Language changes remount it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, ariaLabel])

  useEffect(() => {
    const view = viewRef.current

    if (!view) {
      return
    }

    view.dispatch({
      effects: [
        tabSizeCompartment.reconfigure(EditorState.tabSize.of(editorSettings.tabSize)),
        fontSizeCompartment.reconfigure(fontSizeTheme(editorSettings.fontSize)),
        wrapCompartment.reconfigure(editorSettings.wordWrap ? EditorView.lineWrapping : []),
      ],
    })
  }, [
    editorSettings.fontSize,
    editorSettings.tabSize,
    editorSettings.wordWrap,
    fontSizeCompartment,
    tabSizeCompartment,
    wrapCompartment,
  ])

  useEffect(() => {
    const view = viewRef.current

    if (!view) {
      return
    }

    const current = view.state.doc.toString()

    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      })
    }
  }, [value])

  useEffect(() => {
    const view = viewRef.current

    if (!view) {
      return
    }

    view.dispatch({ effects: setErrorLine.of(errorLine) })
  }, [errorLine])

  return <div className="code-editor" ref={host} />
}
