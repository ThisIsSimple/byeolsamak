import type { ReadingCache } from './memory.js'

/** The subset of Cloudflare KV this app uses. */
export interface KvLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}

export class KvCache implements ReadingCache {
  constructor(private readonly kv: KvLike) {}

  async get(key: string): Promise<string | null> {
    return this.kv.get(key)
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.kv.put(key, value, { expirationTtl: ttlSeconds })
  }
}
