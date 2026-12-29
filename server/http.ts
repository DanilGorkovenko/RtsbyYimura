import { createServer, type RequestListener } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { networkInterfaces } from 'node:os'
import { createLobby } from './rooms.ts'

const mime: Record<string, string> = {
  '.js': 'text/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.webp': 'image/webp', '.png': 'image/png'
}

function localIP() {
  try {
    return Object.values(networkInterfaces()).flat().find(item =>
      item && item.family === 'IPv4' && !item.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(item.address)
    )?.address
  } catch {
    return undefined
  }
}

const assets: RequestListener = async (request, response) => {
  const path = request.url?.split('?')[0] ?? ''
  if (path !== '/' && path !== '/dawn.webp' && !/^\/assets\/[\w.-]+$/.test(path)) {
    response.writeHead(404).end()
    return
  }
  const file = path === '/' ? 'index.html' : path.slice(1)
  try {
    const content = await readFile(resolve('dist', file))
    response.writeHead(200, {
      'Content-Type': mime[extname(file)] || 'application/octet-stream',
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
    }).end(content)
  } catch {
    response.writeHead(404).end('Run npm run build before starting the server.')
  }
}

export function gameServer(handler: RequestListener = assets, graceMs?: number) {
  const lobby = createLobby(graceMs)
  const server = createServer((request, response) => {
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    if (request.url === '/health') {
      const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(request.headers.host ?? '')
      const lan = loopback && server.address() && process.env.HOST !== '127.0.0.1' ? localIP() : undefined
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      response.end(JSON.stringify({ ok: true, lan }))
      return
    }
    handler(request, response)
  })
  server.on('upgrade', (request, socket, head) => {
    if (request.url !== '/ws') return socket.destroy()
    const { origin, host } = request.headers
    if (origin && origin !== 'https://' + host && origin !== 'http://' + host) return socket.destroy()
    lobby.sockets.handleUpgrade(request, socket, head, ws => lobby.sockets.emit('connection', ws))
  })
  return { server, shutdown() { lobby.shutdown(); server.close() } }
}
