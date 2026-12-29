import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Database } from './storage.ts'
import { api } from './api.ts'

// Test/preview adapter. Production binds D1 directly.
export function localDatabase() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../../drizzle/0000_matches.sql', import.meta.url), 'utf8'))
  const database: Database = {
    prepare(sql) {
      const stmt = db.prepare(sql)
      let values: (string | number)[] = []
      return {
        bind(...args) { values = args; return this },
        async first<T>() { return (stmt.get(...values) as T | undefined) ?? null },
        async run() { return { meta: { changes: Number(stmt.run(...values).changes) } } }
      }
    }
  }
  return { database, close: () => db.close() }
}

export function previewApi() {
  const { database } = localDatabase()
  return async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 2048) return res.writeHead(413).end()
      chunks.push(chunk)
    }
    const request = new Request('http://localhost' + req.url, {
      method: req.method, headers: new Headers(req.headers as Record<string, string>),
      body: size ? Buffer.concat(chunks) : undefined
    })
    const response = await api(request, database)
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()))
  }
}
