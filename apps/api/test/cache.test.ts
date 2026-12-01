import { describe, expect, it } from 'vitest'
import { KvCache } from '../src/cache/kv.js'
import { MemoryCache } from '../src/cache/memory.js'
import { TieredCache } from '../src/cache/tiered.js'
import { WorkersCacheApiCache, defaultWorkersCache, type CacheApiLike } from '../src/cache/workers-cache.js'
import { readingCache } from '../src/cache/select.js'

class FakeKv {
  readonly store = new Map<string, string>()
  readonly puts: Array<{ key: string; ttl?: number }> = []
  gets = 0
  async get(key: string) {
    this.gets += 1
    return this.store.get(key) ?? null
  }
  async put(key: string, value: string, options?: { expirationTtl?: number }) {
    this.puts.push({ key, ttl: options?.expirationTtl })
    this.store.set(key, value)
  }
}

class FakeEdgeCache implements CacheApiLike {
  readonly store = new Map<string, Response>()
  async match(request: Request) {
    return this.store.get(request.url)?.clone()
  }
  async put(request: Request, response: Response) {
    this.store.set(request.url, response)
  }
}

describe('memory cache', () => {
  it('expires entries and drops the oldest beyond its size', async () => {
    const cache = new MemoryCache(2)
    await cache.set('a', '1', 60)
    await cache.set('b', '2', 60)
    await cache.set('c', '3', 60)
    expect(cache.size).toBe(2)
    expect(await cache.get('a')).toBeNull()
    expect(await cache.get('c')).toBe('3')
    await cache.set('gone', 'x', -1)
    expect(await cache.get('gone')).toBeNull()
  })
})

describe('Workers Cache API adapter', () => {
  it('stores under a synthetic GET URL with max-age', async () => {
    const edge = new FakeEdgeCache()
    const cache = new WorkersCacheApiCache(edge)
    expect(await cache.get('reading:abc')).toBeNull()
    await cache.set('reading:abc', '{"intro":"손님"}', 604800)
    expect(await cache.get('reading:abc')).toBe('{"intro":"손님"}')
    const [url] = [...edge.store.keys()]
    expect(url).toBe('https://reading-cache.byeolsamak.internal/reading%3Aabc')
    expect(edge.store.get(url)?.headers.get('cache-control')).toBe('public, max-age=604800')
    expect(defaultWorkersCache()).toBeNull()
  })
})

describe('tiered cache', () => {
  it('reads memory first, falls back to KV, and backfills memory', async () => {
    const memory = new MemoryCache()
    const kv = new FakeKv()
    const cache = new TieredCache([memory, new KvCache(kv)])
    await cache.set('k', 'v', 100)
    expect(kv.puts).toEqual([{ key: 'k', ttl: 100 }])
    expect(await cache.get('k')).toBe('v')
    expect(kv.gets).toBe(0)

    // 다른 isolate: 메모리는 비어 있고 KV에만 있다.
    const cold = new MemoryCache()
    const second = new TieredCache([cold, new KvCache(kv)])
    expect(await second.get('k')).toBe('v')
    expect(kv.gets).toBe(1)
    expect(await second.get('k')).toBe('v')
    expect(kv.gets).toBe(1)
    expect(await second.get('missing')).toBeNull()
  })

  it('survives a failing layer', async () => {
    const broken = { get: () => Promise.reject(new Error('down')), set: () => Promise.reject(new Error('down')) }
    const memory = new MemoryCache()
    const cache = new TieredCache([broken, memory])
    await cache.set('k', 'v', 100)
    expect(await cache.get('k')).toBe('v')
  })

  it('picks KV when READING_CACHE is bound, and plain memory in Node', async () => {
    const kv = new FakeKv()
    const bound = readingCache({ READING_CACHE: kv })
    await bound.set('k', 'v', 60)
    expect(kv.store.get('k')).toBe('v')
    expect(readingCache({})).toBeInstanceOf(MemoryCache)
  })
})
