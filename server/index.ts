import { gameServer } from './http.ts'

const dev = process.argv.includes('--dev')
const vite = dev ? await (await import('vite')).createServer({
  server: { middlewareMode: true, hmr: false }, appType: 'spa'
}) : undefined
const { server, shutdown } = gameServer(vite?.middlewares)
const port = Number(process.env.PORT || 3000)
const host = process.env.HOST || '0.0.0.0'
server.listen(port, host, () => console.log(`Рубеж Зари • http://localhost:${port}`))
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    shutdown()
    void vite?.close()
  })
}
