import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { READING_PATH, withWebPersona } from './worker/persona'

const here = (file: string) => resolve(import.meta.dirname, file)
const API_DEV = process.env.API_DEV_URL ?? 'http://localhost:3000'
const MAX_BODY_BYTES = 16 * 1024

/**
 * 개발 서버에서 화면 Worker(worker/index.ts)가 하는 일 가운데 한 가지를 흉내 낸다:
 * 풀이 요청(POST /v1/readings/<주제>) 본문의 persona를 허용 목록(yeoul, bamnuni, santa)으로 맞추고 로컬 API로 넘긴다.
 * 그 밖의 /v1, /api 요청은 아래 proxy가 그대로 넘긴다. 로컬 API에는 키와 토큰을 붙이지 않는다(node.ts가 인증 없이 열려 있을 때의 개발 경로다).
 */
function webPersonaDevProxy(): Plugin {
  return {
    name: 'byeolsamak-web-persona',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0]
        if (req.method !== 'POST' || !READING_PATH.test(path)) return next()
        const chunks: Buffer[] = []
        let size = 0
        req.on('data', (chunk: Buffer) => {
          size += chunk.byteLength
          if (size <= MAX_BODY_BYTES) chunks.push(chunk)
        })
        req.on('end', () => {
          const send = (status: number, type: string, body: string | Buffer) => {
            res.statusCode = status
            res.setHeader('content-type', type)
            res.end(body)
          }
          const fail = (status: number, code: string, message: string) =>
            send(status, 'application/json; charset=UTF-8', JSON.stringify({ error: { code, message } }))
          if (size > MAX_BODY_BYTES) return fail(413, 'payload_too_large', `본문은 ${MAX_BODY_BYTES}바이트까지 받습니다.`)
          fetch(API_DEV + path, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: withWebPersona(Buffer.concat(chunks).toString('utf8')),
          })
            .then(async (upstream) =>
              send(upstream.status, upstream.headers.get('content-type') ?? 'application/json', Buffer.from(await upstream.arrayBuffer())),
            )
            .catch(() => fail(502, 'upstream_error', '풀이 서버에 닿지 못했어요. npm run dev:api 가 떠 있는지 확인해 주세요.'))
        })
      })
    },
  }
}

export default defineConfig({
  plugins: [webPersonaDevProxy()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: here('index.html'),
        read: here('read.html'),
        compatibility: here('compatibility.html'),
        manse: here('manse.html'),
      },
    },
  },
  server: {
    port: 5173,
    // VITE_API_BASE_URL이 비어 있으면 화면은 같은 출처로 부르고, 개발 서버가 API로 넘긴다.
    // 풀이 요청은 위의 webPersonaDevProxy가 먼저 받아 persona를 적어 넣는다.
    proxy: {
      '/v1': API_DEV,
      '/api': API_DEV,
    },
  },
})
