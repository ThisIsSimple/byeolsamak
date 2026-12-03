import { corsOriginsFromEnv } from './api/cors.js'
import { createSandboxApp } from './sandbox/app.js'

/**
 * 스테이징(샌드박스) Worker `byeolsamak-api-staging`의 엔트리. https://api-staging.saju.yeodam.ai
 * 실제 만세력 계산 + 문장 틀 풀이 + API 키 → 액세스 토큰 인증. 모델을 부르지 않는다.
 * 이 파일에서 llm/gemini.ts, llm/index.ts, reading/service.ts로 닿는 import를 만들지 않는다
 * (test/sandbox.test.ts가 번들을 검사한다). 프로덕션 엔트리는 index.ts다.
 */
export interface StagingEnv {
  SAJU_ENV?: string
  /** 스테이징에서만 `*`를 받는다. 비어 있어도 `*`다. 목록을 적으면 그 출처만 허용한다. */
  CORS_ALLOW_ORIGINS?: string
  /**
   * Worker 시크릿(wrangler secret put). 서비스별 API 키와 액세스 토큰을 서명·검증한다. vars에 적지 않는다.
   * 없어도 Worker는 뜬다. 그때는 공개 데모 키(bsk_test_demo)만 통한다.
   */
  API_KEY_SIGNING_SECRET?: string
}

let app: ReturnType<typeof createSandboxApp> | null = null

function sandboxApp(env: StagingEnv) {
  if (!app) {
    const origins = (env.CORS_ALLOW_ORIGINS ?? '').trim()
    const anyOrigin = origins === '' || origins.split(',').some((origin) => origin.trim() === '*')
    app = createSandboxApp({
      corsOrigins: anyOrigin ? '*' : corsOriginsFromEnv(env),
      signingSecret: env.API_KEY_SIGNING_SECRET,
    })
  }
  return app
}

export default {
  fetch(request: Request, env: StagingEnv): Response | Promise<Response> {
    return sandboxApp(env).fetch(request)
  },
}
