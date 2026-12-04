import { useEffect, useMemo, useState } from 'react'
import type { JSX } from 'react'
import type {
  ReferenceEntry,
  ReferenceLanguage,
  ReferencePackSummary,
  ReferenceSummary,
} from '../../../shared/types'
import { Markdown } from '../components/Markdown'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { shortcutLabel, shortcuts } from '../lib/shortcuts'

const languageLabels: Record<ReferenceLanguage, string> = {
  python: 'Python',
  typescript: 'TypeScript',
  java: 'Java',
  go: 'Go',
}

const languageOrder: readonly ReferenceLanguage[] = ['python', 'typescript', 'java', 'go']
const maxVisibleEntriesPerLanguage = 120

interface ReferenceViewProps {
  readonly compact?: boolean
  readonly language?: ReferenceLanguage
  readonly onInsertCode?: (code: string) => void
}

export function ReferenceView({
  compact = false,
  language: fixedLanguage,
  onInsertCode,
}: ReferenceViewProps): JSX.Element {
  const [entries, setEntries] = useState<readonly ReferenceSummary[]>([])
  const [query, setQuery] = useState('')
  const [language, setLanguage] = useState<ReferenceLanguage | 'all'>(fixedLanguage ?? 'all')
  const [selected, setSelected] = useState<ReferenceEntry | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [packs, setPacks] = useState<readonly ReferencePackSummary[]>([])
  const [packUrl, setPackUrl] = useState('')
  const [packBusy, setPackBusy] = useState(false)
  const [packMessage, setPackMessage] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (fixedLanguage) {
      setLanguage(fixedLanguage)
    }
  }, [fixedLanguage])

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError(null)

      const request = query.trim()
        ? window.baseCase.reference.search(query, language === 'all' ? undefined : language)
        : window.baseCase.reference.list(language === 'all' ? undefined : language)

      void request
        .then((nextEntries) => {
          if (!cancelled) {
            setEntries(nextEntries)
          }
        })
        .catch((loadError: unknown) => {
          if (!cancelled) {
            setError(loadError instanceof Error ? loadError.message : String(loadError))
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoading(false)
          }
        })
    }, 120)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [language, query, reloadKey])

  useEffect(() => {
    if (compact) {
      return
    }

    void window.baseCase.reference
      .listPacks()
      .then(setPacks)
      .catch((error: unknown) => {
        setPackMessage(error instanceof Error ? error.message : String(error))
      })
  }, [compact])

  const installPack = (): void => {
    if (!packUrl.trim() || packBusy) {
      return
    }

    setPackBusy(true)
    setPackMessage(null)

    void window.baseCase.reference
      .installPack(packUrl.trim())
      .then(async (installed) => {
        setPacks(await window.baseCase.reference.listPacks())
        setPackUrl('')
        setPackMessage(`Installed ${installed.name} (${installed.entryCount} entries).`)
        setReloadKey((current) => current + 1)
      })
      .catch((error: unknown) => {
        setPackMessage(error instanceof Error ? error.message : String(error))
      })
      .finally(() => setPackBusy(false))
  }

  const removePack = (pack: ReferencePackSummary): void => {
    if (packBusy) {
      return
    }

    setPackBusy(true)
    setPackMessage(null)

    void window.baseCase.reference
      .removePack(pack.id)
      .then((nextPacks) => {
        setPacks(nextPacks)
        setPackMessage(`Removed ${pack.name}.`)
        setReloadKey((current) => current + 1)
      })
      .catch((error: unknown) => {
        setPackMessage(error instanceof Error ? error.message : String(error))
      })
      .finally(() => setPackBusy(false))
  }

  const { visibleEntries, hiddenCount } = useMemo(() => {
    const counts = new Map<ReferenceLanguage, number>()
    const visible: ReferenceSummary[] = []

    for (const entry of entries) {
      const count = counts.get(entry.language) ?? 0

      if (count >= maxVisibleEntriesPerLanguage) {
        continue
      }

      counts.set(entry.language, count + 1)
      visible.push(entry)
    }

    return { visibleEntries: visible, hiddenCount: entries.length - visible.length }
  }, [entries])

  const grouped = useMemo(() => {
    const groups = new Map<ReferenceLanguage, ReferenceSummary[]>()

    for (const entry of visibleEntries) {
      const group = groups.get(entry.language)

      if (group) {
        group.push(entry)
      } else {
        groups.set(entry.language, [entry])
      }
    }

    return groups
  }, [visibleEntries])

  const chooseById = (id: string): void => {
    setSelected(null)
    setError(null)

    void window.baseCase.reference
      .get(id)
      .then(setSelected)
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : String(loadError))
      })
  }

  const choose = (entry: ReferenceSummary): void => chooseById(entry.id)

  const copyExample = (): void => {
    if (!selected?.example) {
      return
    }

    void navigator.clipboard.writeText(selected.example).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    })
  }

  if (selected) {
    return (
      <div className={compact ? 'reference-panel' : 'workspace-stack'}>
        <div className="list-toolbar reference-detail-toolbar">
          <div>
            <Button variant="ghost" onClick={() => setSelected(null)}>
              ← Back to results
            </Button>
            <div className="reference-detail-heading">
              <span className="problem-meta">
                <span className="tag">{languageLabels[selected.language]}</span>
                <span className="tag">{selected.kind}</span>
                <span className="tag">{selected.version}</span>
              </span>
              <h2>{selected.title}</h2>
              <code className="reference-symbol">{selected.symbol}</code>
            </div>
            <p className="muted">{selected.summary}</p>
          </div>
        </div>

        <div className="reference-detail">
          <Markdown>{selected.body}</Markdown>

          {selected.example ? (
            <section className="reference-example">
              <div className="reference-example-heading">
                <h3>Example</h3>
                <div className="settings-actions">
                  {onInsertCode ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onInsertCode(selected.example ?? '')}
                    >
                      Insert into editor
                    </Button>
                  ) : null}
                  <Button variant="ghost" size="sm" onClick={copyExample}>
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
              </div>
              <pre>
                <code>{selected.example}</code>
              </pre>
            </section>
          ) : null}

          {selected.returns || selected.complexity ? (
            <dl className="reference-facts">
              {selected.returns ? (
                <>
                  <dt>Returns</dt>
                  <dd>{selected.returns}</dd>
                </>
              ) : null}
              {selected.complexity ? (
                <>
                  <dt>Complexity</dt>
                  <dd>{selected.complexity}</dd>
                </>
              ) : null}
            </dl>
          ) : null}

          {selected.seeAlso.length > 0 ? (
            <section>
              <h3>Related</h3>
              <div className="reference-related">
                {selected.seeAlso.map((id) => (
                  <button
                    className="reference-related-button"
                    key={id}
                    type="button"
                    onClick={() => chooseById(id)}
                  >
                    {id.split('/').at(-1)?.replaceAll('-', ' ')}
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          <p className="muted reference-attribution">
            {selected.license} · {selected.attribution}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className={compact ? 'reference-panel' : 'workspace-stack'}>
      <div className="list-toolbar">
        <div>
          <h2>Reference library</h2>
          <p className="muted">
            {entries.length} {entries.length === 1 ? 'entry' : 'entries'} · offline syntax and API
            lookup
          </p>
        </div>
        <input
          className="input search-input"
          type="search"
          placeholder="Search syntax, API, or an error…"
          aria-label="Search reference"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {!fixedLanguage ? (
        <div className="learn-filters" role="group" aria-label="Reference language">
          <button
            type="button"
            className="learn-filter"
            aria-pressed={language === 'all'}
            onClick={() => setLanguage('all')}
          >
            All languages
          </button>
          {languageOrder.map((id) => (
            <button
              key={id}
              type="button"
              className="learn-filter"
              aria-pressed={language === id}
              onClick={() => setLanguage(id)}
            >
              {languageLabels[id]}
            </button>
          ))}
        </div>
      ) : null}

      {!compact ? (
        <details className="reference-packs">
          <summary>
            Documentation packs
            {packs.length > 0 ? ` (${packs.length})` : ''}
          </summary>
          <div className="reference-pack-body">
            <p className="muted">
              Add optional full-documentation packs from a trusted ZIP URL. Packs are validated
              locally and remain available offline after installation.
            </p>

            {packs.length > 0 ? (
              <ul className="reference-pack-list">
                {packs.map((pack) => (
                  <li key={pack.id}>
                    <span>
                      <strong>{pack.name}</strong>{' '}
                      <span className="muted">
                        v{pack.version} · {pack.entryCount} entries
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => removePack(pack)}
                      disabled={packBusy}
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No optional documentation packs installed.</p>
            )}

            <div className="reference-pack-install">
              <Input
                value={packUrl}
                onChange={(event) => setPackUrl(event.target.value)}
                placeholder="https://example.com/docs-pack.zip"
                aria-label="Reference pack URL"
              />
              <Button variant="secondary" onClick={installPack} disabled={packBusy}>
                {packBusy ? 'Installing…' : 'Install from URL'}
              </Button>
            </div>
            {packMessage ? <p className="muted">{packMessage}</p> : null}
          </div>
        </details>
      ) : null}

      {error ? (
        <div className="callout callout-error" role="alert">
          {error}
        </div>
      ) : loading ? (
        <div className="empty-state">
          <h2>Searching the reference…</h2>
        </div>
      ) : entries.length === 0 ? (
        <div className="empty-state">
          <h2>No reference entries found.</h2>
          <p>Try a symbol name, a concept such as “priority queue,” or an error message.</p>
        </div>
      ) : (
        <>
          <div className="reference-groups">
            {[...grouped.entries()].map(([groupLanguage, groupEntries]) => (
              <section key={groupLanguage} className="reference-group">
                <h3>{languageLabels[groupLanguage]}</h3>
                <div className="reference-list">
                  {groupEntries.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      className="reference-row"
                      onClick={() => choose(entry)}
                    >
                      <span className="reference-row-main">
                        <span className="reference-row-title">
                          {entry.title}
                          <span className="tag">{entry.kind}</span>
                        </span>
                        <code>{entry.symbol}</code>
                        <span className="reference-row-summary">{entry.summary}</span>
                      </span>
                      <span className="problem-arrow" aria-hidden="true">
                        →
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>

          {hiddenCount > 0 ? (
            <p className="muted reference-hint">
              Showing the first {visibleEntries.length} of {entries.length} entries. Search to
              narrow the list.
            </p>
          ) : null}
        </>
      )}

      <p className="muted reference-hint">
        Tip: use the Reference button while coding, or press{' '}
        <kbd>{shortcutLabel(shortcuts.reference)}</kbd> (F1 also works).
      </p>
    </div>
  )
}
