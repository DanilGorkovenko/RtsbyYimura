import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { gameServer } from './http.ts'

const dev = process.argv.includes('--dev')
const online = dev && (process.argv.includes('--online') || existsSync('.openai/hosting.json'))
const vite = dev ? await (await import('vite')).createServer({
  server: { middlewareMode: true, hmr: false, allowedHosts: ['terminal.local'] }, appType: 'spa',
  define: { 'import.meta.env.VITE_ONLINE': JSON.stringify(online) }
}) : undefined

function preview(handler: ReturnType<typeof import('./online/local.ts').previewApi>) {
  const server = createServer((req, res) => {
    if (req.url === '/api/room' || req.url === '/health') void handler(req, res)
    else vite!.middlewares(req, res)
  })
  return { server, shutdown() { server.close() } }
}

const { server, shutdown } = online ? preview((await import('./online/local.ts')).previewApi()) : gameServer(vite?.middlewares)
const portOption = process.argv.indexOf('--port')
const port = Number(process.env.PORT || (portOption > 0 ? process.argv[portOption + 1] : 3000))
const host = process.env.HOST || '0.0.0.0'
server.listen(port, host, () => console.log(`Рубеж Зари • http://localhost:${port}`))
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    shutdown()
    void vite?.close()
  })
}
