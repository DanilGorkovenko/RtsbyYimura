import { exchange } from './match.ts'
import type { Database } from './storage.ts'

const json = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
})

export async function api(request: Request, db: Database): Promise<Response> {
  const { pathname } = new URL(request.url)
  try {
    if (pathname === '/health' && request.method === 'GET') {
      await db.prepare('SELECT revision FROM matches LIMIT 1').first()
      return json({ ok: true, online: true })
    }
    if (pathname !== '/api/room') return json({ ok: false }, 404)
    if (request.method !== 'POST') return json({ ok: false }, 405)
    const origin = request.headers.get('sec-fetch-site')
    if (origin && origin !== 'same-origin') return json({ ok: false }, 403)
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return json({ ok: false }, 415)
    if (Number(request.headers.get('content-length')) > 2048 || !request.body) return json({ ok: false }, 413)
    const reader = request.body.getReader()
    const bytes = new Uint8Array(2048)
    let offset = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > bytes.length) {
        await reader.cancel()
        return json({ ok: false }, 413)
      }
      bytes.set(value, offset)
      offset += value.length
    }
    let data
    try {
      data = JSON.parse(new TextDecoder().decode(bytes.subarray(0, offset)))
    } catch {
      return json({ ok: false }, 400)
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return json({ ok: false }, 400)
    return json(await exchange(db, data))
  } catch (error) {
    console.error('Match service:', error instanceof Error ? error.message : 'unavailable')
    return json({ ok: false }, 503)
  }
}
