import type { ReadingCache } from './memory.js'

/**
 * 앞에서부터 읽는다. 뒤 층에서 찾으면 앞 층에 채운다. 쓰기는 모든 층에 한다.
 * 한 층이 실패해도 다음 층으로 넘어간다.
 */
export class TieredCache implements ReadingCache {
  constructor(
    private readonly layers: ReadingCache[],
    /** 뒤 층에서 찾은 값을 앞 층에 둘 시간. 원래 남은 TTL은 알 수 없어 짧게 둔다. */
    private readonly backfillTtlSeconds = 3600,
  ) {}

  async get(key: string): Promise<string | null> {
    for (let index = 0; index < this.layers.length; index++) {
      let value: string | null = null
      try {
        value = await this.layers[index].get(key)
      } catch {
        continue
      }
      if (value === null) continue
      for (const earlier of this.layers.slice(0, index)) {
        await earlier.set(key, value, this.backfillTtlSeconds).catch(() => {})
      }
      return value
    }
    return null
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await Promise.all(this.layers.map((layer) => layer.set(key, value, ttlSeconds).catch(() => {})))
  }
}
