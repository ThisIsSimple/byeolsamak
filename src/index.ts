import { createApp } from './api/app.js'
import { KvCache, type KvLike } from './cache/kv.js'
import { MemoryCache } from './cache/memory.js'
import { cacheTtlSeconds, createProviderFromEnv } from './llm/index.js'
import { priceRatesFromEnv, type EnvLike } from './llm/pricing.js'

export interface WorkerEnv extends EnvLike {
  READING_CACHE?: KvLike
}

let app: ReturnType<typeof createApp> | null = null

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    if (!app) {
      app = createApp({
        provider: createProviderFromEnv(env),
        cache: env.READING_CACHE ? new KvCache(env.READING_CACHE) : new MemoryCache(),
        ttlSeconds: cacheTtlSeconds(env),
        rates: priceRatesFromEnv(env),
      })
    }
    return app.fetch(request)
  },
}
