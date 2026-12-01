import { createApp } from './api/app.js'
import { corsOriginsFromEnv } from './api/cors.js'
import { KvCache, type KvLike } from './cache/kv.js'
import { MemoryCache } from './cache/memory.js'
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
      cache: env.READING_CACHE ? new KvCache(env.READING_CACHE) : new MemoryCache(),
      ttlSeconds: cacheTtlSeconds(env),
      rates: priceRatesFromEnv(env),
      corsOrigins: corsOriginsFromEnv(env),
      deadlineMs: deadlineFromEnv(env.READING_DEADLINE_MS),
    })
  }
  return app
}

export default {
  fetch(request: Request, env: WorkerEnv): Response | Promise<Response> {
    return apiApp(env).fetch(request)
  },
}
