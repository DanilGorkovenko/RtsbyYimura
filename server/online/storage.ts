// Small common subset of D1 and the local SQLite adapter.
type Statement = {
  bind(...values: (string | number)[]): Statement
  first<T>(): Promise<T | null>
  run(): Promise<{ meta: { changes: number } }>
}
export type Database = { prepare(sql: string): Statement }
export type Row = { revision: number; payload: string }

export function storage(db: Database) {
  return {
    read(code: string) {
      return db.prepare('SELECT revision, payload FROM matches WHERE code = ?').bind(code).first<Row>()
    },
    async create(code: string, payload: string, expires: number, now: number) {
      await db.prepare('DELETE FROM matches WHERE expires <= ?').bind(now).run()
      const result = await db.prepare(
        'INSERT OR IGNORE INTO matches (code, revision, payload, expires) SELECT ?, 1, ?, ? WHERE (SELECT count(*) FROM matches) < 100'
      ).bind(code, payload, expires).run()
      return result.meta.changes === 1
    },
    async update(code: string, revision: number, payload: string, expires: number) {
      const result = await db.prepare(
        'UPDATE matches SET revision = revision + 1, payload = ?, expires = ? WHERE code = ? AND revision = ?'
      ).bind(payload, expires, code, revision).run()
      return result.meta.changes === 1
    }
  }
}
