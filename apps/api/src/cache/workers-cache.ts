import type { ReadingCache } from './memory.js'

/** Workers Cache API(`caches.default`)에서 이 앱이 쓰는 부분. */
export interface CacheApiLike {
  match(request: Request): Promise<Response | undefined>
  put(request: Request, response: Response): Promise<void>
}

/**
 * KV 바인딩이 없을 때 쓰는 Workers Cache API 어댑터.
 * 키를 합성 URL로 바꿔 GET 응답으로 넣는다. 데이터센터마다 따로 차고, 계정 설정이 필요 없다.
 * 값은 닉네임과 생년월일이 없는 풀이 JSON이다.
 */
export class WorkersCacheApiCache implements ReadingCache {
  constructor(
    private readonly cache: CacheApiLike,
    private readonly baseUrl = 'https://reading-cache.byeolsamak.internal/',
  ) {}

  async get(key: string): Promise<string | null> {
    const response = await this.cache.match(this.request(key))
    if (!response || !response.ok) return null
    return response.text()
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.cache.put(
      this.request(key),
      new Response(value, {
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': `public, max-age=${Math.max(1, Math.floor(ttlSeconds))}`,
        },
      }),
    )
  }

  private request(key: string): Request {
    return new Request(new URL(encodeURIComponent(key), this.baseUrl), { method: 'GET' })
  }
}

/** Workers 런타임이면 `caches.default`, 아니면 null. */
export function defaultWorkersCache(): CacheApiLike | null {
  const store = (globalThis as { caches?: { default?: CacheApiLike } }).caches
  return store?.default ?? null
}
