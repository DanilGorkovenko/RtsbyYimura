import { build } from 'vite'
import { existsSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { extname } from 'node:path'

const manifest = '.openai/hosting.json'
const online = process.argv.includes('--online') || existsSync(manifest)
const client = await build({
  define: { 'import.meta.env.VITE_ONLINE': JSON.stringify(online) },
  build: { write: !online, chunkSizeWarningLimit: 700 }
})
if (online) {
  const mime = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2'
  }
  const files = {}
  function add(path, bytes) {
    const type = mime[extname(path)]
    if (!type) throw new Error('Unknown asset: ' + path)
    files['/' + path] = [type, Buffer.from(bytes).toString('base64')]
  }
  add('dawn.webp', readFileSync('public/dawn.webp'))
  for (const asset of client.output) add(asset.fileName, asset.type === 'chunk' ? asset.code : asset.source)
  await build({
    publicDir: false,
    define: { __GAME_FILES__: JSON.stringify(files) },
    build: {
      ssr: 'server/online/index.ts', target: 'es2022', outDir: 'dist', emptyOutDir: true,
      rolldownOptions: { output: { entryFileNames: 'server/index.js' } }
    }
  })
  if (existsSync(manifest)) {
    mkdirSync('dist/.openai', { recursive: true })
    copyFileSync(manifest, 'dist/.openai/hosting.json')
  }
}
