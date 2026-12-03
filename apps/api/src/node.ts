import { serve } from '@hono/node-server'
import { createApp } from './api/app.js'
import { corsOriginsFromEnv } from './api/cors.js'
import { MemoryCache } from './cache/memory.js'
import { loadDotEnv } from './env.js'
import { cacheTtlSeconds, createProviderFromEnv } from './llm/index.js'
import { deadlineFromEnv } from './reading/service.js'
import { priceRatesFromEnv } from './llm/pricing.js'

loadDotEnv()

const env = process.env
const app = createApp({
  provider: createProviderFromEnv(env),
  cache: new MemoryCache(),
  ttlSeconds: cacheTtlSeconds(env),
  rates: priceRatesFromEnv(env),
  corsOrigins: corsOriginsFromEnv(env),
  deadlineMs: deadlineFromEnv(env.READING_DEADLINE_MS),
  // 로컬 개발 서버는 API_KEY_SIGNING_SECRET을 두었을 때만 인증을 건다. 없으면 Vite 화면이 바로 부를 수 있게 열어 둔다.
  ...(env.API_KEY_SIGNING_SECRET?.trim() ? { auth: { signingSecret: env.API_KEY_SIGNING_SECRET } } : {}),
})

const port = Number(env.PORT ?? 3000)
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`별사막 API http://localhost:${info.port}`)
})
