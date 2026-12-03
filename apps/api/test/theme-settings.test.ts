import { afterEach, describe, expect, it, vi } from 'vitest'
import { todayFortuneResponseSchema } from '@byeolsamak/contracts'
import { createApp } from '../src/api/app.js'
import { MemoryCache } from '../src/cache/memory.js'
import { createReadingProviders, MockProvider } from '../src/llm/index.js'
import { readingSchema } from '../src/reading/schema.js'
import { READING_SETTINGS } from '../src/reading/themes.js'

const today = 'today-fortune'
const person = { calendar: 'solar', date: '1994-08-17', time: null, nickname: '손님', gender: 'female', birthplace: { name: '서울' } }
const input = { person, on: '2026-12-04', preview: true }
const first = { id: 'pace', title: '오늘의 속도', focus: '하루의 속도를 살펴요' }
const second = { id: 'habit', title: '작은 습관', focus: '생활 속 작은 습관을 살펴요' }
const post = (body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const originals = { [today]: READING_SETTINGS[today], natal: READING_SETTINGS.natal }

afterEach(() => {
  Object.assign(READING_SETTINGS, originals)
  vi.unstubAllGlobals()
})

describe('테마 설정', () => {
  it('selects the configured model on the Gemini request and partitions the cache by actual model', async () => {
    const fetch = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      line: '물의 기운이 닿아요.', body: '준비한 말을 정리해요.', action: '첫 문장을 읽어 봐요.',
    }) }] } }] }))
    vi.stubGlobal('fetch', fetch)
    const providers = createReadingProviders({ GEMINI_API_KEY: 'test-only' })
    const app = createApp({ ...providers, cache: new MemoryCache() })
    const run = async () => todayFortuneResponseSchema.parse(await (await app.request('/v1/readings/today-fortune', post(input))).json())
    expect((await run()).model).toBe('gemini-4-hydrogen')
    READING_SETTINGS[today] = { ...originals[today], ai: { provider: 'gemini', model: 'theme-test-model' } }
    expect(await run()).toMatchObject({ provider: 'gemini', model: 'theme-test-model', sample: false, cache: 'miss' })
    expect((await run()).cache).toBe('hit')
    expect(fetch).toHaveBeenNthCalledWith(2, expect.stringContaining('/theme-test-model:generateContent'), expect.anything())
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(providers.providerForTheme('natal')).toBe(providers.provider)
    expect(createReadingProviders({ LLM_PROVIDER: 'mock' }).providerForTheme(today).id).toBe('mock')
    READING_SETTINGS[today] = { ai: { provider: 'mock' } }
    expect(await run()).toMatchObject({ provider: 'mock', model: 'mock', sample: true })
  })

  it('uses the same section plan in a preview prompt, Gemini schema, validation and output', async () => {
    READING_SETTINGS.natal = { sections: { preview: [second, first] } }
    const provider = new MockProvider()
    const calls = vi.spyOn(provider, 'complete')
    const app = createApp({ provider, cache: new MemoryCache() })
    const res = await app.request('/v1/readings/natal', post(input))
    expect(res.status).toBe(200)
    const { reading } = await res.json() as { reading: { sections: Array<{ id: string }> } }
    expect(reading.sections.map(s => s.id)).toEqual(['habit', 'pace'])
    expect(calls.mock.calls[0][0].responseSchema).toMatchObject({ properties: { sections: { minItems: 2, maxItems: 2 } } })
    expect(JSON.stringify(calls.mock.calls[0][0].messages)).toContain(first.focus)
    const schema = readingSchema('natal', true)
    expect(schema.safeParse({ ...reading, sections: [...reading.sections].reverse() }).success).toBe(false)
    expect(schema.safeParse({ ...reading, sections: [...reading.sections, reading.sections[0]] }).success).toBe(false)
  })

  it('allows extra today cards and different preview/full order while retaining the original fields', async () => {
    const provider = new MockProvider()
    const calls = vi.spyOn(provider, 'complete')
    const app = createApp({ provider, cache: new MemoryCache() })
    const body = { id: 'body', title: '하루 흐름', focus: '일정을 읽어요' }
    READING_SETTINGS[today] = { sections: { full: [first, body], preview: [body] } }
    const run = async (preview: boolean) => todayFortuneResponseSchema.parse(await (await app.request('/v1/readings/today-fortune', post({ ...input, preview }))).json())
    const full = await run(false)
    expect(full.reading.sections?.map(s => s.id)).toEqual(['pace', 'body'])
    expect(full.reading.sections?.[1].body).toBe(full.reading.body)
    expect(full.reading.action).toBeTruthy()
    expect(calls.mock.calls[0][0].responseSchema).toMatchObject({ properties: { sections: { minItems: 1, maxItems: 1 } } })
    expect((await run(true)).reading.sections?.map(s => s.id)).toEqual(['body'])
    READING_SETTINGS[today] = { sections: { preview: [second] } }
    const changed = await run(true)
    expect(changed.cache).toBe('miss')
    expect(changed.reading.sections?.map(s => s.id)).toEqual(['habit'])
  })
})
