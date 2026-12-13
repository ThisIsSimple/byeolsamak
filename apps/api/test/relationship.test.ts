import { createHash } from 'node:crypto'
import { PAIR_RELATIONSHIPS, type PairRelationship } from '@byeolsamak/contracts'
import { calculateChart } from '@byeolsamak/saju-engine'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/api/app.js'
import { MemoryCache } from '../src/cache/memory.js'
import { MockProvider } from '../src/llm/mock.js'
import type { LlmProvider, LlmRequest } from '../src/llm/types.js'
import { buildMessages } from '../src/reading/prompts.js'
import { checkRelationship } from '../src/reading/relationship-check.js'
import type { PersonaId } from '../src/reading/personas.js'
import { PAIR_RELATIONSHIP_LINES, partsOf } from '../src/reading/themes.js'
import { createSandboxApp, SANDBOX_DEMO_KEY } from '../src/sandbox/app.js'

// 지어낸 입력이다. 실제 사람의 생일이 아니다.
const person = { nickname: '모래', gender: 'female', calendar: 'solar', date: '1995-03-15', time: '14:30', birthplace: { name: '서울', longitude: 126.978 } } as const
const other = { ...person, nickname: '별', gender: 'male', date: '1990-05-15' } as const
const child = { ...person, nickname: '콩', date: '2016-07-02' } as const
const adults = [calculateChart(person), calculateChart(other)]
const withChild = [calculateChart(other), calculateChart(child)]

/**
 * 관계를 고른 궁합의 프롬프트 묶음. 고르지 않은 묶음은 personas.test.ts가 고정한다.
 * 관계 줄을 일부러 고칠 때만(COMPATIBILITY_PROMPT_VERSION을 올리면서) 다시 적는다.
 */
const RELATIONSHIP_PROMPTS_SHA256 = '84441f48db04b8f206e5da137832c7662d57d347fa851ea845ab82155ed5acff'

const prompts = (charts: typeof adults, relationship?: PairRelationship, persona?: PersonaId) =>
  [false, true].flatMap((preview) =>
    partsOf('compatibility', preview).map((part) =>
      buildMessages({ theme: 'compatibility', preview, charts, part, relationship, persona }).map((message) => message.content),
    ),
  )

/** 모델 호출을 세고 모은다. rewrite가 있으면 mock의 출력을 바꿔 돌려준다. */
function spy(rewrite?: (text: string, call: number) => string) {
  const mock = new MockProvider()
  const requests: LlmRequest[] = []
  const provider: LlmProvider = {
    id: mock.id,
    model: mock.model,
    complete: async (request) => {
      requests.push(request)
      const response = await mock.complete(request)
      return rewrite ? { ...response, text: rewrite(response.text, requests.length) } : response
    },
  }
  return { provider, requests }
}

function setup(rewrite?: (text: string, call: number) => string) {
  const { provider, requests } = spy(rewrite)
  const logs: Record<string, unknown>[] = []
  const app = createApp({ provider, cache: new MemoryCache(), log: (entry) => logs.push(entry) })
  const post = async (body: unknown) => {
    const response = await app.request('/v1/readings/compatibility', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: response.status, json: (await response.json()) as Record<string, any> } // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  return { post, requests, logs }
}

describe('relationship in the prompt', () => {
  it('adds its line to every compatibility prompt, preview and each part, and nothing else', () => {
    const none = prompts(adults)
    for (const relationship of PAIR_RELATIONSHIPS) {
      const line = PAIR_RELATIONSHIP_LINES[relationship]
      prompts(adults, relationship).forEach((messages, index) => {
        expect(messages[0]).toBe(none[index][0])
        expect(messages[1].split('\n')).toContain(line)
        expect(messages[1].replace(`${line}\n`, '')).toBe(none[index][1])
      })
    }
  })

  it('also reaches the persona that reads whole (sarak)', () => {
    for (const messages of prompts(adults, 'coworker', 'sarak')) expect(messages[1]).toContain(PAIR_RELATIONSHIP_LINES.coworker)
  })

  it('keeps lover and coworker away from a pair with a child, and keeps friend and family', () => {
    expect(prompts(withChild, 'lover')).toEqual(prompts(withChild))
    expect(prompts(withChild, 'coworker')).toEqual(prompts(withChild))
    for (const relationship of ['friend', 'family'] as const) {
      expect(prompts(withChild, relationship)[0][1]).toContain(PAIR_RELATIONSHIP_LINES[relationship])
    }
  })

  it('reads lovers only when both are adults in 2027', () => {
    const teen = { ...person, nickname: '콩', date: '2012-04-10' } as const
    const lastAllowed = { ...person, nickname: '콩', date: '2007-05-20' } as const
    const firstRefused = { ...person, nickname: '콩', date: '2008-05-20' } as const
    for (const young of [teen, firstRefused]) {
      for (const pair of [[calculateChart(other), calculateChart(young)], [calculateChart(young), calculateChart({ ...young, gender: 'male' })]]) {
        expect(prompts(pair, 'lover')).toEqual(prompts(pair))
      }
    }
    expect(prompts([calculateChart(other), calculateChart(lastAllowed)], 'lover')[0][1]).toContain(PAIR_RELATIONSHIP_LINES.lover)
    // 청소년이 든 쌍도 동료·친구·가족은 그대로 본다(15세 미만만 동료를 보지 않는다).
    expect(prompts([calculateChart(other), calculateChart(teen)], 'coworker')[0][1]).toContain(PAIR_RELATIONSHIP_LINES.coworker)
  })

  it('stays as pinned', () => {
    const corpus = PAIR_RELATIONSHIPS.map((relationship) => [prompts(adults, relationship), prompts(withChild, relationship)])
    expect(createHash('sha256').update(JSON.stringify(corpus)).digest('hex')).toBe(RELATIONSHIP_PROMPTS_SHA256)
  })
})

describe('checkRelationship', () => {
  const said = (body: string) => ({ summary: body })

  it('rejects romance words unless the two are lovers or nothing was picked', () => {
    for (const word of ['연애', '연인', '데이트', '애인', '결혼', '썸']) {
      for (const relationship of ['friend', 'family', 'coworker'] as const) {
        const result = checkRelationship(said(`둘은 ${word} 이야기를 해요.`), adults, relationship)
        expect(result.ok, `${relationship} ${word}`).toBe(false)
        // 로그에는 고른 사이를 남기지 않는다.
        if (!result.ok) expect(result.logReason).not.toMatch(/친구|가족|동료|friend|family|coworker|연인/)
      }
      expect(checkRelationship(said(`${word} 이야기`), adults, 'lover')).toEqual({ ok: true })
      expect(checkRelationship(said(`${word} 이야기`), adults, undefined)).toEqual({ ok: true })
    }
  })

  it('leaves look-alike words alone', () => {
    for (const body of ['좋은 인연인 것 같아요.', '우연인 듯해요.', '프로필을 업데이트해요.', '영상의 썸네일을 골라요.', '서로에게 함께 배우자고 말해요.']) {
      expect(checkRelationship(said(body), adults, 'coworker'), body).toEqual({ ok: true })
    }
  })
})

describe('POST /v1/readings/compatibility with a relationship', () => {
  it('reads every relationship, adults and a child, preview and full', async () => {
    for (const relationship of PAIR_RELATIONSHIPS) {
      for (const [personA, personB] of [[person, other], [other, child]]) {
        for (const preview of [false, true]) {
          const { post, logs } = setup()
          const { status } = await post({ personA, personB, relationship, preview })
          expect(status, `${relationship} ${personB.nickname} ${preview}`).toBe(200)
          expect(logs.filter((entry) => entry.event === 'reading_invalid')).toEqual([])
        }
      }
    }
  })

  it('does not echo the value, and caches each relationship on its own', async () => {
    const { post, requests } = setup()
    const body = { personA: person, personB: other, preview: true }
    const none = await post(body)
    const friend = await post({ ...body, relationship: 'friend' })
    const lover = await post({ ...body, relationship: 'lover' })
    const again = await post({ ...body, relationship: 'friend' })
    expect([none, friend, lover, again].map((result) => result.json.cache)).toEqual(['miss', 'miss', 'miss', 'hit'])
    expect(requests).toHaveLength(3)
    expect(Object.keys(friend.json)).toEqual(Object.keys(none.json))
    expect(JSON.stringify(friend.json)).not.toMatch(/relationship|friend/)
  })

  it('asks again when a friends reading talks about dating', async () => {
    const { post, requests, logs } = setup((text, call) => {
      if (call > 1) return text
      const reading = JSON.parse(text) as { summary: string }
      return JSON.stringify({ ...reading, summary: '둘은 데이트를 자주 해요.' })
    })
    const { status, json } = await post({ personA: person, personB: other, preview: true, relationship: 'friend' })
    expect(status).toBe(200)
    expect(json.attempts).toBe(2)
    expect(requests).toHaveLength(2)
    expect(logs).toContainEqual(expect.objectContaining({ event: 'reading_invalid', reason: '고른 사이에 맞지 않는 표현이 있다.' }))
  })

  it('refuses a value outside the list without repeating it', async () => {
    const { post, requests } = setup()
    for (const relationship of ['married', '연인', '', null]) {
      const { status, json } = await post({ personA: person, personB: other, relationship })
      expect(status, String(relationship)).toBe(400)
      expect(json.error.code).toBe('invalid_input')
      expect(json.error.message).toContain('relationship')
      expect(json.error.message).not.toContain('married')
    }
    expect(requests).toHaveLength(0)
  })

  it('is accepted by the staging sandbox, which reads the same either way', async () => {
    const app = createSandboxApp({ signingSecret: 'test-relationship-secret-not-real' })
    const issued = await app.request('/v1/auth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: SANDBOX_DEMO_KEY }) })
    const { access_token: token } = (await issued.json()) as { access_token: string }
    const post = async (extra: object) => {
      const response = await app.request('/v1/readings/compatibility', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ personA: person, personB: other, ...extra }),
      })
      return { status: response.status, reading: ((await response.json()) as { reading?: unknown }).reading }
    }
    const none = await post({})
    expect(none.status).toBe(200)
    expect(await post({ relationship: 'family' })).toEqual(none)
    expect((await post({ relationship: 'married' })).status).toBe(400)
  })
})
