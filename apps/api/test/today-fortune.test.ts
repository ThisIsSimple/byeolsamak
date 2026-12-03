import { todayFortuneResponseSchema } from '@byeolsamak/contracts'
import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/api/app.js'
import { signLiveApiKey } from '../src/auth/live.js'
import { MemoryCache } from '../src/cache/memory.js'
import { MockProvider } from '../src/llm/mock.js'
import { todayFortuneFacts } from '../src/reading/today-fortune.js'
import { createSandboxApp, SANDBOX_DEMO_KEY, signApiKey } from '../src/sandbox/app.js'

const path = '/v1/readings/today-fortune'
const person = { date: '1994-08-17', calendar: 'solar' } as const
const base = { on: '2026-12-04', person, preview: true }
const post = (body: unknown, headers = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

describe('오늘의 운세', () => {
  it('uses Korean midnight for an omitted report date', () => {
    const input = { person, schedule: 'none' as const }
    expect(todayFortuneFacts(input, Date.parse('2026-12-03T14:59:59Z')).on).toBe('2026-12-03')
    expect(todayFortuneFacts(input, Date.parse('2026-12-03T15:00:00Z')).on).toBe('2026-12-04')
  })

  it('grounds advice in the same facts and partitions the cache by schedule, day and edition', async () => {
    const provider = new MockProvider()
    const calls = vi.spyOn(provider, 'complete')
    const app = createApp({ provider, cache: new MemoryCache() })
    const read = async (body: unknown) => todayFortuneResponseSchema.parse(await (await app.request(path, post(body))).json())
    const presentation = await read({ ...base, schedule: 'presentation' })
    const meeting = await read({ ...base, schedule: 'meeting' })
    expect(meeting.reading.basis).toBe('내 일간 乙(을) · 목 / 오늘 일진 壬子(임자) · 천간 수, 지지 수')
    expect(meeting.reading.basis).toBe(presentation.reading.basis)
    expect(meeting.reading.action).not.toBe(presentation.reading.action)
    expect(meeting.cache).toBe('miss')
    const repeat = await read({ ...base, schedule: 'meeting', person: { ...person, nickname: '가상별님' } })
    expect(repeat.cache).toBe('hit')
    expect(repeat.usage.inputTokens).toBe(0)
    expect((await read({ ...base, schedule: 'meeting', on: '2026-12-05' })).cache).toBe('miss')
    const full = await read({ ...base, schedule: 'meeting', preview: false })
    expect(full.cache).toBe('miss')
    expect(full.reading.body.length).toBeGreaterThan(meeting.reading.body.length)
    expect((await read(base)).cache).toBe('miss')
    expect((await read({ ...base, schedule: 'none' })).cache).toBe('hit')
    expect(JSON.stringify([repeat, calls.mock.calls])).not.toMatch(/1994-08-17|가상별님/)
  })

  it.each([true, false])('composes the same theme and facts with either authorized voice (preview=%s)', async preview => {
    const provider = new MockProvider()
    const calls = vi.spyOn(provider, 'complete')
    const signingSecret = crypto.randomUUID()
    const app = createApp({ provider, cache: new MemoryCache(), auth: { signingSecret }, log: () => {} })
    const key = await signLiveApiKey(signingSecret, 'tsugumi')
    const token = await (await app.request('/v1/auth/token', post({ api_key: key }))).json() as { access_token: string }
    const headers = { authorization: `Bearer ${token.access_token}` }
    const read = async (persona?: string) => {
      const res = await app.request(path, post({ ...base, schedule: 'rest', preview, persona }, headers))
      expect(res.status).toBe(200)
      return todayFortuneResponseSchema.parse(await res.json())
    }
    const yeoul = await read()
    const sarak = await read('sarak')
    expect(sarak).toMatchObject({ persona: 'sarak', model: yeoul.model, charts: yeoul.charts, today: yeoul.today, cache: 'miss' })
    expect(sarak.reading.basis).toBe(yeoul.reading.basis)
    expect(sarak.reading.sections?.map(({ id, title }) => ({ id, title })))
      .toEqual(yeoul.reading.sections?.map(({ id, title }) => ({ id, title })))
    expect(sarak.reading.line).not.toBe(yeoul.reading.line)
    expect(sarak.reading.body).not.toBe(yeoul.reading.body)
    expect(sarak.reading.action).not.toBe(yeoul.reading.action)
    expect(await read('yeoul')).toMatchObject({ cache: 'hit', reading: yeoul.reading })
    expect(await read('sarak')).toMatchObject({ cache: 'hit', reading: sarak.reading })
    expect(calls).toHaveBeenCalledTimes(2)
    const [yeoulCall, sarakCall] = calls.mock.calls.map(([request]) => request)
    expect(yeoulCall.messages[0].content).toContain('여울이')
    expect(sarakCall.messages[0].content).toContain('사락')
    expect(sarakCall.messages[1]).toEqual(yeoulCall.messages[1])
    expect(sarakCall.responseSchema).toEqual(yeoulCall.responseSchema)
  })

  it('rejects invalid inputs before generation and retries invalid output once', async () => {
    const provider = new MockProvider()
    const calls = vi.spyOn(provider, 'complete')
    const app = createApp({ provider, cache: new MemoryCache(), log: () => {} })
    for (const patch of [{ schedule: 'personal text' }, { on: '2026-02-30' }, { persona: 'sarak' }]) {
      expect((await app.request(path, post({ ...base, ...patch }))).status).toBe(400)
    }
    expect(calls).not.toHaveBeenCalled()
    calls.mockResolvedValue({ text: '{"line":"한 줄","body":"본문","action":"일주 갑자예요."}', estimatedTokens: true, usage: { inputTokens: 4, outputTokens: 3, thoughtsTokens: 0 } })
    const res = await app.request(path, post(base))
    expect(res.status).toBe(502)
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_model_output' } })
    expect(calls).toHaveBeenCalledTimes(2)
    expect(calls.mock.calls[1][0].messages.at(-1)?.content).toContain('계산 결과와 다릅니다')
  })

  it('renders a distinct authorized sandbox voice for each schedule', async () => {
    const signingSecret = crypto.randomUUID()
    const app = createSandboxApp({ signingSecret })
    const key = await signApiKey(signingSecret, 'tsugumi')
    const token = await (await app.request('/v1/auth/token', post({ api_key: key }))).json() as { access_token: string }
    const headers = { authorization: `Bearer ${token.access_token}` }
    for (const schedule of ['presentation', 'meeting', 'backlog', 'rest', 'none']) {
      const read = async (persona: string) => todayFortuneResponseSchema.parse(
        await (await app.request(path, post({ ...base, preview: false, schedule, persona }, headers))).json())
      const yeoul = await read('yeoul')
      const sarak = await read('sarak')
      expect(sarak.reading.basis).toBe(yeoul.reading.basis)
      expect(sarak.reading.action).not.toBe(yeoul.reading.action)
      expect(sarak.seed).not.toBe(yeoul.seed)
    }
  })

  it('uses the same contract in the authenticated sandbox, with deterministic samples and ETags', async () => {
    const app = createSandboxApp()
    expect((await app.request(path, post(base))).status).toBe(401)
    const token = await (await app.request('/v1/auth/token', post({ api_key: SANDBOX_DEMO_KEY }))).json() as { access_token: string }
    const headers = { authorization: 'Bearer ' + token.access_token }
    for (const schedule of ['presentation', 'meeting', 'backlog', 'rest', 'none']) {
      const req = { ...base, schedule }
      const result = await app.request(path, post(req, headers))
      const body = todayFortuneResponseSchema.parse(await result.json())
      expect(body.environment).toBe('sandbox')
      expect(body.requestId).toBe(result.headers.get('x-request-id'))
      const etag = result.headers.get('etag')!
      expect((await app.request(path, post(req, { ...headers, 'if-none-match': etag }))).status).toBe(304)
    }
  })
})
