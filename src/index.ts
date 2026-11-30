import { createApp } from './api/app.js'
import { KvCache, type KvLike } from './cache/kv.js'
import { MemoryCache } from './cache/memory.js'
import { cacheTtlSeconds, createProviderFromEnv } from './llm/index.js'
import { priceRatesFromEnv, type EnvLike } from './llm/pricing.js'

/** Subset of the Workers assets binding. Wrangler generates the full Env when types are refreshed. */
export interface AssetsBinding {
  fetch(input: Request): Promise<Response>
}

export interface WorkerEnv extends EnvLike {
  ASSETS?: AssetsBinding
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
    })
  }
  return app
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return apiApp(env).fetch(request)
    }
    if (!env.ASSETS) {
      return new Response('정적 파일이 없습니다.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
    }
    return env.ASSETS.fetch(request)
  },
}
