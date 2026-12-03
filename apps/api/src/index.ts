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
  /**
   * Worker 시크릿. 서비스별 API 키(bsk_live_…)와 액세스 토큰을 서명·검증한다. vars에 적지 않는다.
   * 스테이징과 다른 값이다. 비어 있으면 주제·풀이·토큰 경로가 503으로 닫힌다(열리지 않는다).
   */
  API_KEY_SIGNING_SECRET?: string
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
      auth: { signingSecret: env.API_KEY_SIGNING_SECRET },
    })
  }
  return app
}

export default {
  fetch(request: Request, env: WorkerEnv): Response | Promise<Response> {
    return apiApp(env).fetch(request)
  },
}
