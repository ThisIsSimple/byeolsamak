import type { ExecutionContext } from 'hono'
import { createApp } from './api/app.js'
import { corsOriginsFromEnv } from './api/cors.js'
import type { KvLike } from './cache/kv.js'
import { readingCache } from './cache/select.js'
import { cacheTtlSeconds, createProviderFromEnv } from './llm/index.js'
import { deadlineFromEnv } from './reading/service.js'
import { priceRatesFromEnv, type EnvLike } from './llm/pricing.js'

/** Reading API Worker(byeolsamak-api). 정적 파일은 웹 Worker(apps/web)가 따로 서빙한다. */
export interface WorkerEnv extends EnvLike {
  READING_CACHE?: KvLike
}

let app: ReturnType<typeof createApp> | null = null

function apiApp(env: WorkerEnv) {
  if (!app) {
    app = createApp({
      provider: createProviderFromEnv(env),
      cache: readingCache(env),
      ttlSeconds: cacheTtlSeconds(env),
      rates: priceRatesFromEnv(env),
      corsOrigins: corsOriginsFromEnv(env),
      deadlineMs: deadlineFromEnv(env.READING_DEADLINE_MS),
    })
  }
  return app
}

export default {
  // ctx를 넘겨야 풀이 생성과 캐시 쓰기가 ctx.waitUntil에 걸린다(손님이 먼저 나가도 런타임이 허용하는 시간까지 이어서 돈다).
  fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Response | Promise<Response> {
    return apiApp(env).fetch(request, env, ctx)
  },
}
