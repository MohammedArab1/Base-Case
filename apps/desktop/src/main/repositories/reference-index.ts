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
    const terms = query.trim().split(/\s+/).filter(Boolean).slice(0, 10)

    if (terms.length === 0) {
      return []
    }

    const match = terms.map((term) => `"${term.replaceAll('"', '""')}"*`).join(' AND ')

    try {
      const rows = this.database.connection
        .prepare(
          `SELECT reference_id
           FROM reference_search
           WHERE reference_search MATCH ?
             AND (? = '' OR language = ?)
           ORDER BY bm25(reference_search, 0, 0, 0, 5, 4, 3, 1)
           LIMIT ?`,
        )
        .all(match, language ?? '', language ?? '', limit) as { reference_id?: string }[]

      return rows
        .map((row) => row.reference_id)
        .filter((id): id is string => typeof id === 'string')
    } catch {
      return []
    }
  }
}
