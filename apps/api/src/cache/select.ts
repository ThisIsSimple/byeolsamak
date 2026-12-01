import { KvCache, type KvLike } from './kv.js'
import { MemoryCache, type ReadingCache } from './memory.js'
import { TieredCache } from './tiered.js'
import { WorkersCacheApiCache, defaultWorkersCache } from './workers-cache.js'

/**
 * isolate 메모리 → KV(READING_CACHE 바인딩이 있으면) → 없으면 Workers Cache API.
 * 메모리는 같은 isolate의 반복 요청을, 뒤 층은 isolate와 배포를 넘는 요청을 받는다.
 */
export function readingCache(env: { READING_CACHE?: KvLike }): ReadingCache {
  const memory = new MemoryCache(200)
  if (env.READING_CACHE) return new TieredCache([memory, new KvCache(env.READING_CACHE)])
  const edge = defaultWorkersCache()
  return edge ? new TieredCache([memory, new WorkersCacheApiCache(edge)]) : memory
}
