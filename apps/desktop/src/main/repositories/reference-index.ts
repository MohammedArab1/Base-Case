import type { ReferenceLanguage } from '../../shared/types'
import type { AppDatabase } from '../database'
import type { ReferenceIndexRow } from '../reference'

/** Maintains the FTS5 index for the offline reference library. */
export class ReferenceIndexRepository {
  constructor(private readonly database: AppDatabase) {}

  replace(rows: readonly ReferenceIndexRow[]): void {
    this.database.connection.exec('BEGIN')

    try {
      this.database.connection.exec('DELETE FROM reference_search')
      const insert = this.database.connection.prepare(
        `INSERT INTO reference_search
           (reference_id, language, kind, title, symbol, aliases, body)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )

      for (const row of rows) {
        insert.run(row.id, row.language, row.kind, row.title, row.symbol, row.aliases, row.body)
      }

      this.database.connection.exec('COMMIT')
    } catch (error) {
      this.database.connection.exec('ROLLBACK')
      throw error
    }
  }

  count(): number {
    const row = this.database.connection
      .prepare('SELECT COUNT(*) AS count FROM reference_search')
      .get() as { count?: number } | undefined

    return Number(row?.count ?? 0)
  }

  search(query: string, language?: ReferenceLanguage, limit = 50): string[] {
    const raw = query.trim()
    const terms = raw.split(/\s+/).filter(Boolean).slice(0, 10)

    if (terms.length === 0) {
      return []
    }

    const match = terms.map((term) => `"${term.replaceAll('"', '""')}"*`).join(' AND ')
    const lastTerm = terms.at(-1) ?? raw
    const suffix = `%.${escapeLike(lastTerm)}`

    try {
      const rows = this.database.connection
        .prepare(
          `SELECT reference_id
           FROM reference_search
           WHERE reference_search MATCH ?
             AND (? = '' OR language = ?)
           ORDER BY
             CASE
               WHEN symbol = ? COLLATE NOCASE THEN 0
               WHEN symbol LIKE ? ESCAPE '\\' THEN 1
               WHEN title = ? COLLATE NOCASE THEN 2
               WHEN title LIKE ? ESCAPE '\\' THEN 3
               ELSE 4
             END,
             CASE
               WHEN symbol = ? COLLATE NOCASE THEN length(reference_id)
               WHEN symbol LIKE ? ESCAPE '\\' THEN length(reference_id)
               ELSE 0
             END,
             bm25(reference_search, 0, 0, 0, 5, 4, 3, 1),
             reference_id
           LIMIT ?`,
        )
        .all(
          match,
          language ?? '',
          language ?? '',
          raw,
          suffix,
          raw,
          suffix,
          raw,
          suffix,
          limit,
        ) as {
        reference_id?: string
      }[]

      return rows
        .map((row) => row.reference_id)
        .filter((id): id is string => typeof id === 'string')
    } catch {
      return []
    }
  }
}

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')
}
