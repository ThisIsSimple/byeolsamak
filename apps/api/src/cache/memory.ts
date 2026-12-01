export interface ReadingCache {
  get(key: string): Promise<string | null>
  set(key: string, value: string, ttlSeconds: number): Promise<void>
}

interface Entry {
  value: string
  expiresAt: number
}

/** isolate(또는 Node 프로세스) 안의 캐시. 오래된 것부터 버려 maxEntries를 넘지 않는다. */
export class MemoryCache implements ReadingCache {
  private readonly entries = new Map<string, Entry>()

  constructor(private readonly maxEntries = 500) {}

  async get(key: string): Promise<string | null> {
    const entry = this.entries.get(key)
    if (!entry) return null
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key)
      return null
    }
    return entry.value
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.entries.delete(key)
    this.entries.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 })
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
  }

  get size(): number {
    return this.entries.size
  }
}
