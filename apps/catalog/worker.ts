/**
 * theme.byeolsamak.com의 Worker. 정적 자산(dist/)을 그대로 내고, /json 은 OpenAPI 명세(dist/openapi.json, 실측 응답 포함),
 * /json/lite 는 응답 본문을 뺀 판(dist/openapi-lite.json)으로 돌린다.
 * 자산에 없는 경로만 여기로 온다(/json 은 자산이 아니다). 외부 에이전트가 바로 읽게 CORS를 연다(공개 문서다).
 */
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
}

const SPECS: Record<string, string> = { '/json': '/openapi.json', '/json/lite': '/openapi-lite.json' }

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const file = SPECS[url.pathname.replace(/\/+$/, '')]
    if (file) {
      const asset = await env.ASSETS.fetch(new Request(new URL(file, url), { method: 'GET' }))
      const headers = new Headers(asset.headers)
      headers.set('content-type', 'application/json; charset=utf-8')
      headers.set('access-control-allow-origin', '*')
      headers.set('cache-control', 'public, max-age=300')
      return new Response(request.method === 'HEAD' ? null : asset.body, { status: asset.status, headers })
    }
    return env.ASSETS.fetch(request)
  },
}
