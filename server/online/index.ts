import { api } from './api.ts'
import type { Database } from './storage.ts'

// The build embeds only public Vite outputs. No source, DB file or host settings.
declare const __GAME_FILES__: Record<string, [string, string]>
const files = __GAME_FILES__

function decode(base64: string) {
  const binary = atob(base64)
  const output = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) output[i] = binary.charCodeAt(i)
  return output
}

export default {
  async fetch(request: Request, env: { DB: Database }) {
    const path = new URL(request.url).pathname
    if (path === '/health' || path === '/api/room') return api(request, env.DB)
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 })
    const file = files[path === '/' ? '/index.html' : path]
    if (!file) return new Response(null, { status: 404 })
    const [mime, base64] = file
    const body = request.method === 'HEAD' ? null : decode(base64)
    return new Response(body, { headers: {
      'Content-Type': mime, 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
    } })
  }
}
