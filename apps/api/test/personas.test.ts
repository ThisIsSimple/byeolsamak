import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { personasResponseSchema, readingResponseSchema } from '@byeolsamak/contracts'
import { calculateChart } from '@byeolsamak/saju-engine'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/api/app.js'
import { signLiveApiKey } from '../src/auth/live.js'
import { MemoryCache } from '../src/cache/memory.js'
import { loadPersonas } from '../../../fixtures/load.js'
import { MockProvider, renderMockReading } from '../src/llm/mock.js'
import type { LlmProvider } from '../src/llm/types.js'
import { checkSarak, personaChecks } from '../src/reading/persona-checks.js'
import { PERSONA_VOICE, SARAK_DAILY_SHAPE } from '../src/reading/persona-voice.js'
import { DEFAULT_PERSONA_ID, PERSONAS, listPersonas, resolvePersona } from '../src/reading/personas.js'
import { buildMessages, promptContext } from '../src/reading/prompts.js'
import type { Reading } from '../src/reading/schema.js'
import { ReadingError, generateReading } from '../src/reading/service.js'
import { THEME_IDS, partsOf } from '../src/reading/themes.js'
import { SANDBOX_DEMO_KEY, createSandboxApp, signApiKey } from '../src/sandbox/app.js'
import { renderSandboxReading } from '../src/sandbox/render.js'

const SECRET = 'test-persona-secret-not-real'
const NOW = Date.UTC(2026, 11, 1, 12, 0, 0)
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

const person = {
  nickname: '모래',
  gender: 'female',
  calendar: 'solar',
  date: '1995-03-15',
  time: '14:30',
  birthplace: { name: '서울', longitude: 126.978 },
} as const
const other = { ...person, nickname: '별', gender: 'male', date: '1990-05-15' } as const
const child = { ...person, nickname: '콩', date: '2016-07-02' } as const

/**
 * 기본 풀이(여울이)의 프롬프트 묶음의 해시. 다섯 주제(긴 본편의 조각 포함)와 재시도 문장의 buildMessages·promptContext 출력이다.
 * 프롬프트 v10(쉬운 말 본문과 근거 한 줄, 손님마다 다른 [자리]. 여는 말에 대추야자를 받았다는 안내를 더하지 않는다). 궁합을 따로 떼어 낸 뒤의 값이고, 떼기 전 묶음에서 궁합만 뺀 것과 같은 바이트다.
 * promptContext는 차트를 통째로 담으므로 차트 JSON의 모양이 바뀌어도(계산 v4의 meanSolar와 기둥의 12운성 stage) 다시 적는다. 그때 buildMessages는 그대로여야 한다.
 * 페르소나 코드를 고치다가 기본 풀이의 프롬프트가 한 글자라도 바뀌면 여기서 걸린다.
 * 기본 풀이의 프롬프트를 일부러 고칠 때만(PROMPT_VERSION을 올리면서) 다시 적는다.
 */
const BASELINE_PROMPTS_SHA256 = 'cfcecfd8c11aa5817e1f7822bba42aba74e03348c87113c107180d3f7b53804e'
/**
 * 궁합의 프롬프트 묶음([두 사람 사이] 포함). 궁합의 프롬프트를 일부러 고칠 때만(COMPATIBILITY_PROMPT_VERSION을 올리면서) 다시 적는다.
 * 궁합의 프롬프트는 compatibility-2(긴 본편: 조각 셋, 어린 손님이 든 쌍도 넣는다. 공통 규칙은 프롬프트 v10).
 */
const COMPATIBILITY_PROMPTS_SHA256 = 'ff3c7d991f673330955c95edaac52db7361b9020a711eee526980cdf1f5f97ad'

/**
 * 산타 선물 확인서의 프롬프트 묶음. 다섯 주제의 묶음에서 떼어 따로 고정한다(위 해시가 그대로라는 것이 기존 주제의 프롬프트가 안 바뀌었다는 증거다).
 * 이 주제의 프롬프트를 일부러 고칠 때만 다시 적는다.
 */
const SANTA_PROMPTS_SHA256 = '59576ea6723c7355b34409c2662b5dcead10d0ad6d487bbc4a479ba7e2964ed7'
const SANTA_THEMES = ['santa-gift'] as const
const BASELINE_THEMES = THEME_IDS.filter((theme) => !(SANTA_THEMES as readonly string[]).includes(theme))

function promptCorpus(persona?: 'yeoul', themes: readonly (typeof THEME_IDS)[number][] = BASELINE_THEMES): unknown[] {
  const extra = persona ? { persona } : {}
  const out: unknown[] = []
  for (const who of [person, child]) {
    for (const theme of themes) {
      for (const preview of [false, true]) {
        // 긴 본편은 조각마다 프롬프트가 다르다. 서비스가 실제로 부르는 조각을 모두 넣는다.
        for (const part of partsOf(theme, preview)) {
          const input = { theme, preview, charts: [calculateChart(who)], part, ...extra }
          out.push(buildMessages(input), promptContext(input))
        }
      }
    }
  }
  out.push(buildMessages({ theme: 'natal', preview: false, charts: [calculateChart(person)], retry: { reason: 'r', previous: 'p' }, ...extra }))
  return out
}

function compatibilityCorpus(persona?: 'yeoul'): unknown[] {
  const extra = persona ? { persona } : {}
  const out: unknown[] = []
  // 어른 쌍과 어린 손님이 든 쌍. 본편은 긴 본편이라 조각마다 프롬프트가 다르다.
  for (const pair of [[person, other], [other, child]]) {
    for (const preview of [false, true]) {
      for (const part of partsOf('compatibility', preview)) {
        const input = { theme: 'compatibility' as const, preview, charts: pair.map((who) => calculateChart(who)), part, ...extra }
        out.push(buildMessages(input), promptContext(input))
      }
    }
  }
  return out
}

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const json = async (response: Response | Promise<Response>): Promise<Json> => (await response).json() as Promise<Json>

/** 풀이에서 사람이 읽는 문장만 모은다. factLine은 서버가 만든 사실 줄이라 뺀다. */
function sentences(reading: Json): string {
  const { factLine: _factLine, ...rest } = reading
  return JSON.stringify(rest)
}

describe('persona registry', () => {
  it('has a public default and a private persona, and never lists prompt text', () => {
    expect(DEFAULT_PERSONA_ID).toBe('yeoul')
    expect(PERSONAS.yeoul.visibility).toBe('public')
    expect(PERSONAS.sarak).toMatchObject({ visibility: 'private', clientIds: ['tsugumi'] })
    expect(PERSONAS.bamnuni).toMatchObject({ visibility: 'public', longReading: true, plainBody: true, usesNicknames: true })
    expect(listPersonas(null)).toEqual([
      { id: 'yeoul', displayName: '여울이', description: PERSONAS.yeoul.description, default: true },
      { id: 'bamnuni', displayName: '밤눈이', description: PERSONAS.bamnuni.description, default: false },
      { id: 'santa', displayName: '산타 할아버지', description: PERSONAS.santa.description, default: false },
    ])
    expect(PERSONAS.santa).toMatchObject({ visibility: 'public', longReading: true, plainBody: true, usesNicknames: true })
    expect(listPersonas('web').map((persona) => persona.id)).toEqual(['yeoul', 'bamnuni', 'santa'])
    expect(listPersonas('tsugumi').map((persona) => persona.id)).toEqual(['yeoul', 'bamnuni', 'sarak', 'santa'])
    expect(Object.keys(listPersonas('tsugumi')[2]).sort()).toEqual(['default', 'description', 'displayName', 'id'])
  })

  it('resolves omitted → default, and treats unknown and not-allowed the same', () => {
    expect(resolvePersona(undefined, null)).toEqual({ ok: true, id: 'yeoul', requested: false })
    expect(resolvePersona('yeoul', 'web')).toEqual({ ok: true, id: 'yeoul', requested: true })
    expect(resolvePersona('sarak', 'tsugumi')).toEqual({ ok: true, id: 'sarak', requested: true })
    for (const [id, client] of [['sarak', 'web'], ['sarak', null], ['sarak', 'tsugumi2'], ['nope', 'tsugumi'], ['', 'tsugumi'], ['toString', 'tsugumi'], ['SARAK', 'tsugumi']] as const) {
      expect(resolvePersona(id, client), `${id}/${client}`).toEqual({ ok: false })
    }
  })
})

describe('prompts', () => {
  it('without a persona, are byte-identical to the pinned default prompts', () => {
    expect(sha256(JSON.stringify(promptCorpus()))).toBe(BASELINE_PROMPTS_SHA256)
    expect(sha256(JSON.stringify(compatibilityCorpus()))).toBe(COMPATIBILITY_PROMPTS_SHA256)
    expect(sha256(JSON.stringify(promptCorpus(undefined, SANTA_THEMES)))).toBe(SANTA_PROMPTS_SHA256)
  })

  it('with persona yeoul, are the same as without', () => {
    expect(promptCorpus('yeoul')).toEqual(promptCorpus())
    expect(compatibilityCorpus('yeoul')).toEqual(compatibilityCorpus())
    expect(sha256(JSON.stringify(promptCorpus('yeoul')))).toBe(BASELINE_PROMPTS_SHA256)
  })

  it('with persona sarak, change only the intro/outro voice', () => {
    for (const theme of [...THEME_IDS, 'compatibility'] as const) {
      for (const preview of [false, true]) {
        const charts = theme === 'compatibility' ? [calculateChart(person), calculateChart(other)] : [calculateChart(person)]
        const base = buildMessages({ theme, preview, charts })
        const sarak = buildMessages({ theme, preview, charts, persona: 'sarak' })
        // 말투의 앞 세 줄이 사락의 것으로 바뀌고, '형식:' 앞에 사락 규칙 묶음이 끼어든다. 나머지 줄은 그대로다.
        const sarakOnly = new Set([...PERSONA_VOICE.sarak.toneLines, ...(PERSONA_VOICE.sarak.rules ?? '').split('\n')])
        const yeoulOnly = new Set<string>([...PERSONA_VOICE.yeoul.toneLines, ...(PERSONA_VOICE.yeoul.rules ?? '').split('\n')])
        const baseSystem = base[0].content.split('\n')
        const sarakSystem = sarak[0].content.split('\n')
        expect(sarakSystem.filter((line) => !sarakOnly.has(line))).toEqual(baseSystem.filter((line) => !yeoulOnly.has(line)))
        expect(sarakSystem.filter((line) => sarakOnly.has(line)).length).toBe(sarakOnly.size)
        expect(sarakSystem.indexOf(PERSONA_VOICE.sarak.toneLines[0])).toBe(baseSystem.indexOf(PERSONA_VOICE.yeoul.toneLines[0]))
        expect(sarakSystem.at(-2)).toBe('형식:')
        expect(sarakSystem[sarakSystem.indexOf('형식:') - 1]).toBe((PERSONA_VOICE.sarak.rules ?? '').split('\n').at(-1))

        const text = sarak.map((message) => message.content).join('\n')
        expect(text).not.toMatch(/여울이|대추야자|\[장면\]|사막여우/)
        // 값을 받는 장면이 없다. 미리보기에도 본편으로 이끄는 안내를 붙이지 않는다.
        expect(sarak[1].content).not.toMatch(/본편에 있다는 말|받았다는 말/)
        // [사실]부터는 그대로다. 주제 지시문에도 '[사실]의 …'라는 말이 있어서 줄 머리의 것을 찾는다.
        const facts = (content: string) => content.slice(content.indexOf('\n[사실]\n'))
        expect(sarak[1].content).toContain('\n[사실]\n')
        expect(facts(sarak[1].content)).toBe(facts(base[1].content))
        expect(promptContext({ theme, preview, charts, persona: 'sarak' })).toEqual({ ...promptContext({ theme, preview, charts }), persona: 'sarak' })
      }
    }
  })

  it('carries the rules of docs/personas/sarak.md, and no stub marker', () => {
    const voice = PERSONA_VOICE.sarak
    const text = [...voice.toneLines, voice.rules ?? ''].join('\n')
    for (const rule of [
      '사주집 「별사막」의 주인',
      '별 모래',
      '느리고 낮게',
      '해요체',
      '합쇼체',
      '읽는 사람을 부르지 않는다',
      '저, 나라고 하지 않는다',
      '사주집 안에 머물고 밖으로 나오지 않는다',
      '생김새, 성별, 나이를 문장에 드러내지 않는다',
      '모래판',
      '네 기둥',
      '다섯 기운',
      '나무, 불, 흙, 쇠, 물',
      '풀이 하나에 한 번까지',
      '한자를 쓰지 않는다',
      '마침표와 쉼표만',
      '~하면 좋아요',
      '~가 잘 어울려요',
      '~에 마음이 가요',
      '~하세요',
      '~해야 해요',
      '~는 날이에요',
      "'오늘은'으로 시작하지 않는다",
      '12월 1일, 2027년',
      '한국어 표준말',
      '자라는, 새로 시작하는, 뻗는',
      '따뜻한, 밝히는, 드러나는',
      '머무는, 다지는, 손에 익은',
      '맑은, 또렷한, 덜어 내는',
      '차분한, 흐르는, 스미는',
      '없는 기운을 지어내지 않는다',
      '흉, 액운, 살, 구설수, 손재수, 사고, 조심하지 않으면',
      '건강, 질병, 죽음, 임신',
      '돈, 투자, 시험, 취업, 계약, 소송',
      '만남과 이별의 예언',
      '값, 결제, 유료 풀이',
      '상품, 브랜드, 가게',
      '점수, 순위, 행운의 숫자와 방향',
      '결의 이름과 추구미라는 낱말',
      '츠구미, 연구소, 입주, 연구원, 꼬마',
      '누가 썼는지',
      '태어난 시각을 모른다는 말',
      '쇠의 기운이 들어오는 날이에요. 반짝이는 것 하나가 잘 어울려요.',
      '볕을 받은 모래처럼 천천히 데워져요.',
      '편관이 강해 구설수를 조심해야 하는 날이에요.',
      '행운의 숫자는 7입니다.',
    ]) {
      expect(text, rule).toContain(rule)
    }
    expect(text).not.toMatch(/TODO|스텁|모래가 가라앉지/)
    expect(voice).toMatchObject({ previewIntroHint: '', previewOutroHint: '', fullIntroHint: '', scene: false })
    // line·body는 아직 없는 칸이다. 모양만 적어 두었다.
    expect(SARAK_DAILY_SHAPE.line.maxChars).toEqual({ ko: 60, ja: 60, en: 120 })
    expect(SARAK_DAILY_SHAPE.body.maxChars).toEqual({ ko: 200, ja: 200, en: 400 })
  })
})

describe('sarak output check', () => {
  const chart = calculateChart(person)
  const base = renderMockReading(promptContext({ theme: 'natal', preview: false, charts: [chart], persona: 'sarak' }))
  const withOutro = (outro: string): Reading => ({ ...base, outro })

  it('runs only for sarak', () => {
    expect(personaChecks('yeoul')).toEqual([])
    expect(personaChecks('sarak')).toEqual([checkSarak])
    // 여울이 쪽 mock 풀이는 손님 라벨과 한자를 쓴다. 사락 검사에는 걸리지만 그 검사는 여울이 풀이에 돌지 않는다.
    const yeoul = renderMockReading(promptContext({ theme: 'natal', preview: false, charts: [chart] }))
    expect(checkSarak(yeoul, [chart]).ok).toBe(false)
  })

  it('passes the good examples of the character doc', () => {
    expect(checkSarak(base, [chart])).toEqual({ ok: true })
    for (const good of [
      '나무의 기운이 드는 날이에요. 새로 꺼낸 것 하나가 잘 어울려요.',
      '불이 겹치는 날이에요. 서두르지 말고, 오래 곁에 둔 것을 꺼내 보면 좋아요.',
      '흙이 두텁게 깔리는 날이에요. 오래 입어 손에 익은 것이 편안해요.',
      '쇠의 기운이 들어오는 날이에요. 반짝이는 것 하나가 잘 어울려요.',
      '물이 천천히 스미는 날이에요. 힘을 뺀 차림이 잘 어울려요.',
      '타고난 나무에 물이 닿는 날이에요. 마른 모래에 싹이 트듯 마음이 움직여요.',
      '작은 불빛과 쇠가 만나는 날이에요. 조용한 자리에서 또렷해져요.',
      '타고난 나무의 기운에 쇠가 닿는 날이에요. 가지를 다듬듯, 덜어 낼수록 모양이 또렷해져요. 색을 줄이고 반짝이는 것 하나만 남겨 보면 좋아요.',
      '물이 천천히 스미는 날이에요. 젖은 모래에 발자국이 오래 남듯, 서두르지 않은 것이 오래 남아요. 부드럽게 흐르는 옷감이 잘 어울려요.',
      '타고난 흙 위에 불이 드는 날이에요. 볕을 받은 모래처럼 천천히 데워져요. 오래 곁에 둔 것을 꺼내 보면, 따뜻한 색이 먼저 눈에 들어와요.',
      // 2인칭 '그대'와 순위 매기기가 아니다. Gemini 궁합 실측(2026-12-13)에서 이 두 낱말로 거절됐다.
      '서로의 다른 결을 있는 그대로 두면 좋아요.',
      '일의 속도와 우선순위가 달라 어긋나기 쉬워요.',
    ]) {
      expect(checkSarak(withOutro(good), [chart]), good).toEqual({ ok: true })
    }
  })

  it('rejects the bad examples of the character doc and each kind of banned wording', () => {
    const bad: Array<[string, string]> = [
      ['오늘은 금전운이 크게 들어와요! 복권을 사 보세요.', '부호'],
      ['편관이 강해 구설수를 조심해야 하는 날이에요.', '전문 용어'],
      ['하늘님, 오늘 당신의 사주는 火가 강합니다.', '한자'],
      ['오늘은 최고의 하루가 될 거예요. 무엇을 해도 잘 풀려요.', '과장'],
      ['건강에 주의하세요. 특히 위장이 약해지는 날이에요.', '시키는 말'],
      ['더 자세한 풀이는 본편에서 확인해 보세요.', '시키는 말'],
      ['오늘은 호숫가의 결이 어울려요.', '결의 이름'],
      ['행운의 숫자는 일곱이에요.', '점수'],
      ['두 사람의 순위를 매기지 않아요.', '점수'],
      ['그대에게 물의 기운이 어울려요.', '호칭'],
      ['손님의 기운은 나무 쪽이에요.', '호칭'],
      ['첫째 손님은 불의 기운이 두터워요.', '호칭'],
      ['당신에게 물의 기운이 어울려요.', '호칭'],
      ['모래님에게 쇠의 기운이 드는 날이에요.', '호칭'],
      ['제가 보기에 나무의 기운이 드는 날이에요.', '사락 자신'],
      ['목의 기운이 드는 날이에요.', '목·화·토·금·수'],
      ['오행이 고르게 놓인 날이에요.', '목·화·토·금·수'],
      ['일주에 불의 기운이 놓여 있어요.', '전문 용어'],
      ['좋은 일이 생길 거예요.', '단정'],
      ['마음이 편안하게 돼요.', '단정'],
      ['반드시 좋은 날이에요.', '단정'],
      ['액운이 걷히는 날이에요.', '겁주는 말'],
      ['조심하지 않으면 다툼이 생겨요.', '겁주는 말'],
      ['임신 소식이 들리는 날이에요.', '건강'],
      ['계약은 미루면 좋아요.', '돈'],
      ['새 인연이 나타나요.', '만남'],
      ['결제하면 더 볼 수 있어요.', '값'],
      ['새 가방을 장만하면 좋아요.', '값'],
      ['대박이 나는 날이에요.', '과장'],
      ['추구미에 가까워지는 날이에요.', '츠구미'],
      ['연구소 옆이 잘 어울려요.', '츠구미'],
      ['AI가 보기에 좋은 날이에요.', '사락 자신'],
      ['12월 1일은 쇠의 기운이 드는 날이에요.', '날짜'],
      ['2027년에는 불의 기운이 들어요.', '날짜'],
      ['물의 기운이 드는 날이에요. 오늘은 천천히 가면 좋아요.', '오늘은'],
      ['시각을 몰라서 세 기둥만 읽어요.', '시각'],
      ['코발트 두건이 잘 어울려요.', '생김새'],
      ['쇠의 기운이 드는 날이에요…', '부호'],
      ['쇠의 기운이 드는 날이에요?', '부호'],
      ['쇠의 기운이 드는 날이에요 ✨', '이모지'],
      ['金の気が入ってくる日です。', '한자'],
      ['きらりと光る날이에요.', '일본어'],
      ['쇠의 기운이 드는 날입니다.', '합쇼체'],
      ['쇠의 기운이 드는 날이다.', '해요체'],
      ['쇠의 기운이 드는 날.', '해요체'],
      ['모래 위에 모래가 쌓이는 날이에요.', '모래'],
    ]
    for (const [sentence, why] of bad) {
      const result = checkSarak(withOutro(sentence), [chart])
      expect(result.ok, `${sentence} (${why})`).toBe(false)
      if (!result.ok) expect(result.reason).not.toMatch(/모래가 가라앉지/)
    }
    // 본문 밖의 칸도 본다: 구간 제목, 점수 이름, 달별 낱말, 행운의 물건.
    expect(checkSarak({ ...base, sections: [{ ...base.sections[0], title: '원국' }, ...base.sections.slice(1)] }, [chart]).ok).toBe(false)
    expect(checkSarak({ ...base, scores: [{ ...base.scores[0], note: '점수가 높은 편이에요.' }] }, [chart]).ok).toBe(false)
    expect(checkSarak({ ...base, lucky: { ...base.lucky, item: '金 반지' } }, [chart]).ok).toBe(false)
    // factLine은 서버가 만든 사실 줄이다. 한자와 이름이 있어도 보지 않는다.
    expect(base.factLine).toMatch(/乙/)
  })

  it('lets ordinary words through that only look like banned ones', () => {
    for (const fine of [
      '일주일에 한 번, 조용한 자리가 잘 어울려요.',
      '계획을 세운 뒤에 천천히 가면 좋아요.',
      '상관없이 편안한 것이 잘 어울려요.',
      '햇살이 드는 자리에 마음이 가요.',
      '이런 거예요, 덜어 낼수록 또렷해져요.',
      '시험 삼아 새로 꺼낸 것을 걸쳐 보면 좋아요.',
      '흉내 내지 않아도 좋아요.',
      '너무 서두르지 않아도 좋아요.',
      '힘이 나는 날이에요.',
    ]) {
      expect(checkSarak(withOutro(fine), [chart]), fine).toEqual({ ok: true })
    }
  })

  it('holds for the mock and the sandbox drafts of every fixture persona, theme and preview', () => {
    for (const fixture of loadPersonas()) {
      const charts = [
        calculateChart({
          nickname: fixture.id.slice(0, 20),
          gender: fixture.input.gender === 'M' ? 'male' : 'female',
          calendar: fixture.input.calendar,
          isLeapMonth: fixture.input.isLeapMonth,
          date: fixture.input.date,
          time: fixture.input.time,
          birthplace: { name: fixture.input.place.name, longitude: fixture.input.place.lon },
        }),
      ]
      const pair = [charts[0], chart]
      for (const preview of [false, true]) {
        for (const theme of [...THEME_IDS, 'compatibility'] as const) {
          const used = theme === 'compatibility' ? pair : charts
          const mock = renderMockReading(promptContext({ theme, preview, charts: used, persona: 'sarak' }))
          expect(checkSarak(mock, used), `${fixture.id} ${theme} mock`).toEqual({ ok: true })
          for (const seed of ['a', 'b', 'c', 'd']) {
            const reading = renderSandboxReading(used, theme, preview, seed, 'sarak')
            expect(checkSarak(reading, used), `${fixture.id} ${theme} ${seed}`).toEqual({ ok: true })
            const prose = JSON.stringify({ ...reading, factLine: '' })
            expect(prose).not.toMatch(/손님|[一-鿿]|샌드박스|예시|[!?…]|\d{4}/)
          }
        }
      }
    }
  })
})

describe('sarak retry and failure', () => {
  const chart = calculateChart(person)
  const good = renderMockReading(promptContext({ theme: 'natal', preview: false, charts: [chart], persona: 'sarak' }))
  // 공통 검사(말투·간지)는 통과하고 사락 규칙만 어기는 출력.
  const bad = { ...good, intro: '손님에게 좋은 날이에요!' }

  function scripted(outputs: unknown[]) {
    const seen: string[][] = []
    const provider: LlmProvider = {
      id: 'mock',
      model: 'mock',
      async complete(request) {
        seen.push(request.messages.map((message) => message.content))
        const text = JSON.stringify(outputs[Math.min(seen.length - 1, outputs.length - 1)])
        return { text, estimatedTokens: true, usage: { inputTokens: 1, outputTokens: 1, thoughtsTokens: 0 } }
      },
    }
    return { provider, seen }
  }
  const args = (provider: LlmProvider, cache = new MemoryCache()) => ({
    theme: 'natal' as const,
    preview: false,
    charts: [chart],
    persona: 'sarak' as const,
    provider,
    cache,
    ttlSeconds: 60,
    rates: {} as never,
    log: () => {},
  })

  it('retries once with the reason, then answers', async () => {
    const { provider, seen } = scripted([bad, good])
    const outcome = await generateReading(args(provider))
    expect(outcome).toMatchObject({ attempts: 2, persona: 'sarak' })
    expect(outcome.reading.intro).toBe(good.intro)
    expect(seen.length).toBe(2)
    expect(seen[1].at(-1)).toContain('사락의 문장에 쓰지 않는 표현')
  })

  it('fails with 502 invalid_model_output after the second violation, and stores nothing', async () => {
    const { provider, seen } = scripted([bad])
    const cache = new MemoryCache()
    const error = await generateReading(args(provider, cache)).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ReadingError)
    expect(error).toMatchObject({ status: 502, code: 'invalid_model_output' })
    expect((error as ReadingError).message).not.toMatch(/모래가 가라앉지/)
    expect(seen.length).toBe(2)
    // 고친 문장이나 잘라 낸 문장을 내보내지 않는다. 같은 요청은 다시 모델을 부른다.
    await generateReading(args(provider, cache)).catch(() => {})
    expect(seen.length).toBe(4)
  })

  it('answers the HTTP error with a code and a plain message', async () => {
    // 사락 규칙만 어기는 출력(손님 라벨). 공통 검사는 통과한다. 기본 풀이와 견주려고 한 번에 받는 미리보기로 본다.
    const preview = renderMockReading(promptContext({ theme: 'natal', preview: true, charts: [chart], persona: 'sarak' }))
    const { provider } = scripted([{ ...preview, intro: '손님의 기운을 천천히 읽어요.' }])
    const app = createApp({ provider, cache: new MemoryCache(), auth: { signingSecret: SECRET, now: () => NOW }, log: () => {} })
    const key = await signLiveApiKey(SECRET, 'tsugumi')
    const token = (await json(app.request('/v1/auth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: key }) }))).access_token
    const init = (body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
    const response = await app.request('/v1/readings/natal', init({ person, preview: true, persona: 'sarak' }))
    expect(response.status).toBe(502)
    const body = await json(response)
    expect(Object.keys(body)).toEqual(['error', 'requestId'])
    expect(body.error.code).toBe('invalid_model_output')
    expect(JSON.stringify(body)).not.toMatch(/모래가 가라앉지|intro":/)
    // 같은 출력이라도 기본 페르소나에서는 사락 검사가 돌지 않는다.
    const yeoul = await app.request('/v1/readings/natal', init({ person, preview: true }))
    expect(yeoul.status).toBe(200)
  })
})

describe('cache keys', () => {
  class RecordingCache extends MemoryCache {
    keys: string[] = []
    override async set(key: string, value: string, ttlSeconds: number): Promise<void> {
      this.keys.push(key)
      return super.set(key, value, ttlSeconds)
    }
  }

  it('use the same keys for omitted and yeoul, and separate sarak', async () => {
    const cache = new RecordingCache()
    const args = {
      theme: 'natal' as const,
      preview: false,
      charts: [calculateChart(person)],
      provider: new MockProvider(),
      cache,
      ttlSeconds: 60,
      rates: { inputPerMillionUsd: 0, outputPerMillionUsd: 0, usdToKrw: 0 } as never,
      log: () => {},
    }
    const omitted = await generateReading(args)
    expect(omitted).toMatchObject({ cache: 'miss', persona: 'yeoul' })
    // 기본 풀이의 본편은 긴 본편이다. natal은 조각이 셋(opening, areas-a, areas-b)이라 키도 셋이다.
    const base = [...cache.keys]
    expect(base).toHaveLength(3)
    expect(new Set(base).size).toBe(3)

    // persona를 yeoul이라고 적어도 같은 키를 읽는다. 새로 저장하지 않는다.
    const yeoul = await generateReading({ ...args, persona: 'yeoul' })
    expect(yeoul.cache).toBe('hit')
    expect(yeoul.reading).toEqual(omitted.reading)
    expect(cache.keys).toEqual(base)

    // 사락의 본편은 한 번에 받는다(조각이 하나). 키는 기본 풀이의 어느 것과도 다르다.
    const sarak = await generateReading({ ...args, persona: 'sarak' })
    expect(sarak).toMatchObject({ cache: 'miss', persona: 'sarak' })
    expect(cache.keys.length).toBe(4)
    expect(base).not.toContain(cache.keys[3])
    expect(sarak.reading.keywords).toBeUndefined()
    expect(sarak.reading.sections.every((section) => section.basis === undefined)).toBe(true)
    expect((await generateReading({ ...args, persona: 'sarak' })).cache).toBe('hit')
    // 기본 키는 그대로 여울이 풀이를 가리킨다.
    expect((await generateReading(args)).reading).toEqual(omitted.reading)
  })
})

describe('production app', () => {
  const app = createApp({ provider: new MockProvider(), cache: new MemoryCache(), auth: { signingSecret: SECRET, now: () => NOW }, log: () => {} })

  async function bearer(clientId: string): Promise<Record<string, string>> {
    const key = await signLiveApiKey(SECRET, clientId)
    expect(key.startsWith(`bsk_live_${clientId}_`)).toBe(true)
    const response = await app.request('/v1/auth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: key }),
    })
    return { authorization: `Bearer ${(await json(response)).access_token}` }
  }
  const post = (path: string, body: unknown, headers: Record<string, string>) =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

  it('GET /v1/personas needs a token exactly like /v1/themes', async () => {
    for (const path of ['/v1/personas', '/api/v1/personas']) {
      const [personas, themes] = [await app.request(path), await app.request(path.replace('personas', 'themes'))]
      expect(personas.status).toBe(401)
      expect(personas.headers.get('www-authenticate')).toBe('Bearer')
      // 오류 본문은 같고 요청 ID만 다르다.
      const [left, right] = [await json(personas), await json(themes)]
      expect(left.error).toEqual(right.error)
      expect(Object.keys(left)).toEqual(['error', 'requestId'])
    }
    const key = await signLiveApiKey(SECRET, 'tsugumi')
    const raw = await app.request('/v1/personas', { headers: { authorization: `Bearer ${key}` } })
    expect(raw.status).toBe(401)
    expect((await json(raw)).error.code).toBe('api_key_not_token')
    const closed = createApp({ provider: new MockProvider(), cache: new MemoryCache(), auth: { signingSecret: null }, log: () => {} })
    expect((await closed.request('/v1/personas')).status).toBe(503)
  })

  it('GET /v1/personas hides sarak from other clients and shows it to tsugumi', async () => {
    const web = await app.request('/v1/personas', { headers: await bearer('web') })
    expect(web.status).toBe(200)
    const webText = await web.text()
    expect(personasResponseSchema.parse(JSON.parse(webText)).personas.map((persona) => persona.id)).toEqual(['yeoul', 'bamnuni', 'santa'])
    expect(webText).not.toMatch(/sarak|사락/)

    const tsugumi = await json(app.request('/v1/personas', { headers: await bearer('tsugumi') }))
    expect(personasResponseSchema.parse(tsugumi).personas).toEqual([
      { id: 'yeoul', displayName: '여울이', description: PERSONAS.yeoul.description, default: true },
      { id: 'bamnuni', displayName: '밤눈이', description: PERSONAS.bamnuni.description, default: false },
      { id: 'sarak', displayName: '사락', description: PERSONAS.sarak.description, default: false },
      { id: 'santa', displayName: '산타 할아버지', description: PERSONAS.santa.description, default: false },
    ])
    for (const line of PERSONA_VOICE.sarak.toneLines) expect(JSON.stringify(tsugumi)).not.toContain(line)
    expect(JSON.stringify(tsugumi)).not.toContain('사락 규칙')
  })

  it('omitted persona: no persona field; yeoul explicit: same reading, echoed', async () => {
    const headers = await bearer('web')
    const omitted = await json(post('/v1/readings/natal', { person }, headers))
    expect(Object.keys(omitted)).toEqual(['requestId', 'theme', 'title', 'preview', 'cache', 'attempts', 'provider', 'model', 'sample', 'charts', 'outline', 'reading', 'usage'])
    const yeoul = await json(post('/v1/readings/natal', { person, persona: 'yeoul' }, headers))
    readingResponseSchema.parse(yeoul)
    expect(yeoul.persona).toBe('yeoul')
    expect(yeoul.cache).toBe('hit')
    expect(yeoul.reading).toEqual(omitted.reading)
  })

  it('sarak works for a tsugumi live key, on themes and compatibility', async () => {
    const headers = await bearer('tsugumi')
    for (const preview of [false, true]) {
      const body = await json(post('/v1/readings/natal', { person, preview, persona: 'sarak' }, headers))
      readingResponseSchema.parse(body)
      expect(body).toMatchObject({ persona: 'sarak', cache: 'miss', preview })
      expect(sentences(body.reading)).not.toMatch(/여울이|대추야자|결제|가격|모래님|손님|[一-鿿]/)
      expect(body.reading.intro).toMatch(/요\.$/)
      // 이름은 사실 줄에만 남는다. 차트에는 계산 결과 네 칸뿐이다.
      expect(body.reading.factLine).toContain('모래 사주')
      expect(Object.keys(body.charts[0]).sort()).toEqual(['caveats', 'elements', 'pillars', 'uncertain'])
      expect(JSON.stringify({ ...body, reading: null })).not.toContain('모래')
      // 사락의 본편은 긴 본편이 아니다. 차례(outline)도 싣지 않는다.
      expect(body.outline).toBeUndefined()
      expect(body.reading.keywords).toBeUndefined()
    }
    const pair = await json(post('/v1/readings/compatibility', { personA: person, personB: other, persona: 'sarak' }, headers))
    expect(pair.persona).toBe('sarak')
    // 사락의 궁합 본편은 긴 본편이 아니라 한 번에 받는다. 차례와 열쇠말이 없다.
    expect(pair.outline).toBeUndefined()
    expect(pair.reading.keywords).toBeUndefined()
    expect(sentences(pair.reading)).not.toMatch(/모래님|별님|대추야자|손님/)
    expect(sentences(pair.reading)).toMatch(/두 사람|한쪽/)
    // 같은 클라이언트의 기본 풀이는 그대로 여울이 쪽이다.
    const base = await json(post('/v1/readings/natal', { person, preview: true }, headers))
    expect(base.persona).toBeUndefined()
    expect(base.reading.intro).toContain('모래님')
  })

  it('answers 400 unknown_persona for a bogus id and for sarak from another client, with the same body', async () => {
    const web = await bearer('web')
    const denied = await post('/v1/readings/natal', { person, persona: 'sarak' }, web)
    const bogus = await post('/v1/readings/natal', { person, persona: 'no-such-persona' }, web)
    const bogusForTsugumi = await post('/v1/readings/compatibility', { personA: person, personB: other, persona: 'nope' }, await bearer('tsugumi'))
    // 요청 ID를 뺀 본문이 같다.
    const texts = (await Promise.all([denied, bogus, bogusForTsugumi].map((response) => json(response)))).map((body) => JSON.stringify(body.error))
    for (const response of [denied, bogus, bogusForTsugumi]) expect(response.status).toBe(400)
    expect(JSON.parse(texts[0]).code).toBe('unknown_persona')
    expect(new Set(texts).size).toBe(1)
    expect(texts[0]).not.toMatch(/sarak|사락|private|모래가 가라앉지/)

    const deniedPair = await post('/v1/readings/compatibility', { personA: person, personB: other, persona: 'sarak' }, web)
    expect(deniedPair.status).toBe(400)
    expect((await json(deniedPair)).error.code).toBe('unknown_persona')
    const wrongType = await post('/v1/readings/natal', { person, persona: 7 }, web)
    expect(wrongType.status).toBe(400)
    expect((await json(wrongType)).error.code).toBe('invalid_input')
    // 쿼리스트링의 persona는 읽지 않는다.
    const viaQuery = await json(post('/v1/readings/natal?persona=sarak', { person }, await bearer('tsugumi')))
    expect(viaQuery.persona).toBeUndefined()
    expect(viaQuery.reading.intro).toContain('모래님')
  })

  it('without auth (local dev) only public personas exist', async () => {
    const open = createApp({ provider: new MockProvider(), cache: new MemoryCache(), log: () => {} })
    expect((await json(open.request('/v1/personas'))).personas.map((persona: Json) => persona.id)).toEqual(['yeoul', 'bamnuni', 'santa'])
    const init = (persona: string) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person, persona }) })
    expect((await open.request('/v1/readings/natal', init('yeoul'))).status).toBe(200)
    expect((await json(open.request('/v1/readings/natal', init('sarak')))).error.code).toBe('unknown_persona')
  })
})

describe('sandbox app', () => {
  const app = createSandboxApp({ signingSecret: SECRET, now: () => NOW, log: () => {} })

  async function bearer(apiKey: string): Promise<Record<string, string>> {
    const response = await app.request('/v1/auth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey }),
    })
    expect(response.status).toBe(200)
    return { authorization: `Bearer ${(await json(response)).access_token}` }
  }
  const tsugumi = async () => {
    const key = await signApiKey(SECRET, 'tsugumi')
    expect(key.startsWith('bsk_test_tsugumi_')).toBe(true)
    return bearer(key)
  }
  const demo = () => bearer(SANDBOX_DEMO_KEY)
  const post = (path: string, body: unknown, headers: Record<string, string>) =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

  it('GET /v1/personas needs a token like /v1/themes, hides sarak from demo and others, shows it to tsugumi', async () => {
    const [personas, themes] = [await app.request('/v1/personas'), await app.request('/v1/themes')]
    expect(personas.status).toBe(401)
    expect((await json(personas)).error).toEqual((await json(themes)).error)

    for (const headers of [await demo(), await bearer(await signApiKey(SECRET, 'other-service'))]) {
      const response = await app.request('/v1/personas', { headers })
      expect(response.status).toBe(200)
      expect(response.headers.get('x-saju-environment')).toBe('sandbox')
      const text = await response.text()
      expect(personasResponseSchema.parse(JSON.parse(text)).personas.map((persona) => persona.id)).toEqual(['yeoul', 'bamnuni', 'santa'])
      expect(text).not.toMatch(/sarak|사락/)
    }
    const mine = await json(app.request('/api/v1/personas', { headers: await tsugumi() }))
    expect(mine).toEqual({ personas: listPersonas('tsugumi') })
    expect(mine.personas.map((persona: Json) => persona.id)).toEqual(['yeoul', 'bamnuni', 'sarak', 'santa'])
  })

  it('omitted persona: unchanged body; yeoul explicit: same reading and seed, echoed, own ETag', async () => {
    const headers = await demo()
    const omitted = await post('/v1/readings/natal', { person }, headers)
    const omittedBody = await json(omitted)
    expect(Object.keys(omittedBody)).not.toContain('persona')
    const yeoul = await post('/v1/readings/natal', { person, persona: 'yeoul' }, headers)
    const yeoulBody = await json(yeoul)
    readingResponseSchema.parse(yeoulBody)
    expect(yeoulBody.persona).toBe('yeoul')
    const { persona: _persona, ...rest } = yeoulBody
    expect(rest).toEqual(omittedBody)
    expect(omitted.headers.get('etag')).toBe(`"${omittedBody.seed}"`)
    expect(yeoul.headers.get('etag')).toBe(`"${omittedBody.seed}.yeoul"`)
    const cached = await post('/v1/readings/natal', { person, persona: 'yeoul' }, { ...headers, 'if-none-match': `"${omittedBody.seed}"` })
    expect(cached.status).toBe(200)
  })

  it('sarak for a tsugumi test key: deterministic, no sandbox marker, no name, no payment words', async () => {
    const headers = await tsugumi()
    const cases: Array<[string, Record<string, unknown>]> = [
      ...THEME_IDS.flatMap((theme) => [false, true].map((preview): [string, Record<string, unknown>] => [`/v1/readings/${theme}`, { person, preview, persona: 'sarak' }])),
      ['/v1/readings/compatibility', { personA: person, personB: other, persona: 'sarak' }],
      ['/v1/readings/love-2027', { person: child, persona: 'sarak' }],
    ]
    for (const [path, body] of cases) {
      const first = await post(path, body, headers)
      expect(first.status, path).toBe(200)
      const text = await first.text()
      expect(await (await post(path, body, headers)).text()).toBe(text)
      const parsed = JSON.parse(text) as Json
      readingResponseSchema.parse(parsed)
      expect(parsed).toMatchObject({ persona: 'sarak', sample: true, environment: 'sandbox' })
      expect(text).not.toContain('[샌드박스 예시]')
      expect(sentences(parsed.reading)).not.toMatch(/샌드박스|예시|결제|대추야자|가격|여울이|모래님|별님|콩님|손님|[一-鿿]|[!?…]/)
      expect(parsed.reading.intro).toMatch(/요\.$/)
      expect(parsed.reading.outro).toMatch(/요\.$/)
      expect(checkSarak(parsed.reading as Reading, [])).toEqual({ ok: true })
      expect(first.headers.get('etag')).toBe(`"${parsed.seed}"`)
    }
  })

  it('sarak and the default voice differ only where the persona speaks, and never share a seed or ETag', async () => {
    const headers = await tsugumi()
    const base = await json(post('/v1/readings/new-year-2027', { person }, headers))
    const sarak = await json(post('/v1/readings/new-year-2027', { person, persona: 'sarak' }, headers))
    expect(sarak.seed).not.toBe(base.seed)
    expect(sarak.charts).toEqual(base.charts)
    expect(sarak.reading.factLine).toBe(base.reading.factLine)
    expect(sarak.reading.lucky).toEqual(base.reading.lucky)
    expect(sarak.reading.intro).not.toBe(base.reading.intro)
    expect(base.reading.summary.startsWith('[샌드박스 예시] ')).toBe(true)

    // 닉네임은 여전히 시드에 들어가지 않는다. 사락 풀이는 이름을 문장에 넣지 않으니 사실 줄만 달라진다.
    const renamed = await json(post('/v1/readings/new-year-2027', { person: { ...person, nickname: '노을' }, persona: 'sarak' }, headers))
    expect(renamed.seed).toBe(sarak.seed)
    expect(sentences(renamed.reading)).toBe(sentences(sarak.reading))
    expect(renamed.reading.factLine).toBe(sarak.reading.factLine.replaceAll('모래', '노을'))
  })

  it('answers 400 unknown_persona for a bogus id and for sarak from non-tsugumi keys, with the same body', async () => {
    const texts: string[] = []
    for (const [headers, persona] of [
      [await demo(), 'sarak'],
      [await bearer(await signApiKey(SECRET, 'other-service')), 'sarak'],
      [await demo(), 'bogus'],
      [await tsugumi(), 'bogus'],
    ] as const) {
      const response = await post('/v1/readings/natal', { person, persona }, headers)
      expect(response.status).toBe(400)
      expect(response.headers.get('x-saju-environment')).toBe('sandbox')
      const body = await json(response)
      expect(Object.keys(body)).toEqual(['error', 'requestId'])
      // 요청 ID를 뺀 본문이 같다.
      texts.push(JSON.stringify(body.error))
    }
    expect(JSON.parse(texts[0])).toEqual({ code: 'unknown_persona', message: expect.any(String) })
    expect(new Set(texts).size).toBe(1)
    expect(texts[0]).not.toMatch(/sarak|사락|모래가 가라앉지/)
    const pair = await post('/v1/readings/compatibility', { personA: person, personB: other, persona: 'sarak' }, await demo())
    expect((await json(pair)).error.code).toBe('unknown_persona')
    // 시크릿이 없는 샌드박스에는 demo 클라이언트뿐이라 사락을 쓸 수 없다.
    const open = createSandboxApp({ log: () => {} })
    const token = (await json(open.request('/v1/auth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: SANDBOX_DEMO_KEY }) }))).access_token
    const refused = await open.request('/v1/readings/natal', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ person, persona: 'sarak' }),
    })
    expect(refused.status).toBe(400)
  })
})

interface PersonaGoldenCase {
  id: string
  path: string
  body: Record<string, unknown>
  expect: { status: number; seed: string; bodySha256: string } | null
}

/**
 * 페르소나를 적어 보낸 샌드박스 요청의 골든. 기본 요청의 골든(fixtures/sandbox-golden.json)과 파일을 나눠서,
 * 이쪽을 다시 만들어도 기본 골든은 건드리지 않는다. 다시 만들기: UPDATE_GOLDEN=1 npx vitest run test/personas.test.ts
 */
describe('sandbox persona golden fixtures', () => {
  const file = fileURLToPath(new URL('../fixtures/sandbox-golden-personas.json', import.meta.url))
  const golden = JSON.parse(readFileSync(file, 'utf8')) as { note: string; clientId: string; cases: PersonaGoldenCase[] }
  const app = createSandboxApp({ signingSecret: SECRET, now: () => NOW, log: () => {} })

  const observe = async (entry: PersonaGoldenCase): Promise<NonNullable<PersonaGoldenCase['expect']>> => {
    const key = await signApiKey(SECRET, golden.clientId)
    const token = (await json(app.request('/v1/auth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: key }) }))).access_token
    const response = await app.request(entry.path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(entry.body),
    })
    const text = await response.text()
    return { status: response.status, seed: (JSON.parse(text) as Json).seed, bodySha256: sha256(text) }
  }

  if (process.env.UPDATE_GOLDEN === '1') {
    it('rewrites fixtures/sandbox-golden-personas.json', async () => {
      for (const entry of golden.cases) entry.expect = await observe(entry)
      writeFileSync(file, `${JSON.stringify(golden, null, 2)}\n`)
    })
    return
  }

  it('has cases for both personas', () => {
    expect(golden.cases.some((entry) => entry.body.persona === 'sarak')).toBe(true)
    expect(golden.cases.some((entry) => entry.body.persona === 'yeoul')).toBe(true)
  })

  for (const entry of golden.cases) {
    it(entry.id, async () => {
      expect(await observe(entry)).toEqual(entry.expect)
    })
  }
})

describe('bamnuni persona', () => {
  const chart = calculateChart(person)
  const systemOf = (persona: 'yeoul' | 'bamnuni') =>
    buildMessages({ theme: 'new-year-2027', preview: false, charts: [chart], part: 'months', persona })[0].content

  it('keeps every rule of yeoul and adds its own direct-speech rules', () => {
    const bamnuni = systemOf('bamnuni')
    expect(bamnuni).toContain('밤눈이')
    expect(bamnuni).toContain('밤눈이 규칙')
    expect(bamnuni).toContain('본문에 한자와 사주 용어를 쓰지 않는다')
    expect(systemOf('yeoul')).not.toContain('밤눈이')
  })

  it('does not change the default prompt and keeps its own cache entries apart', async () => {
    expect(sha256(JSON.stringify(promptCorpus()))).toBe(BASELINE_PROMPTS_SHA256)
    const cache = new MemoryCache()
    const args = { theme: 'natal' as const, preview: true, charts: [chart], provider: new MockProvider(), cache, ttlSeconds: 60, rates: {} as never, log: () => {} }
    expect((await generateReading({ ...args, persona: 'yeoul' })).cache).toBe('miss')
    // 같은 프롬프트라도 페르소나 id가 키에 들어가므로 여울이의 캐시를 밤눈이가 받지 않는다.
    expect((await generateReading({ ...args, persona: 'bamnuni' })).cache).toBe('miss')
    expect((await generateReading({ ...args, persona: 'bamnuni' })).cache).toBe('hit')
  })

  it('passes the plain-language check like yeoul: a Hanja line is rejected', async () => {
    const mock = new MockProvider()
    const provider: LlmProvider = {
      id: 'mock',
      model: 'bad',
      async complete(request) {
        const good = await mock.complete(request)
        const reading = JSON.parse(good.text) as Reading
        return { ...good, text: JSON.stringify({ ...reading, summary: '일간이 강해서 좋아요. 甲木이 많아요.' }) }
      },
    }
    await expect(
      generateReading({ theme: 'natal', preview: true, charts: [chart], provider, cache: new MemoryCache(), persona: 'bamnuni', ttlSeconds: 60, rates: {} as never, log: () => {} }),
    ).rejects.toBeInstanceOf(ReadingError)
  })
})

describe('santa persona', () => {
  const chart = calculateChart(person)
  const messages = (persona: 'yeoul' | 'bamnuni' | 'santa', preview = false, part: 'opening' | 'whole' = 'opening') =>
    buildMessages({ theme: 'santa-gift', preview, charts: [chart], part: preview ? 'whole' : part, persona })

  it('keeps every rule of yeoul and adds the laugh-and-greeting rules for intro and outro only', () => {
    const santa = messages('santa')[0].content
    expect(santa).toContain('산타 규칙')
    expect(santa).toContain('본문에 한자와 사주 용어를 쓰지 않는다')
    expect(santa).toContain('호호호, 허허허, 하하하')
    expect(santa).toContain('이모지 🎄를 하나')
    expect(santa).toContain('산타 할아버지의 말은 intro와 outro에만 쓴다')
    for (const other of ['yeoul', 'bamnuni'] as const) expect(messages(other)[0].content, other).not.toContain('산타 규칙')
  })

  it('does not ask a story scene for the opening, and leaves the topic line to the theme', () => {
    const user = messages('santa')[1].content
    expect(user).not.toContain('[장면]')
    expect(user).toContain('[자리]')
    expect(user).toContain('호탕한 웃음과 크리스마스 인사로 열고')
    // 목소리는 주제에 묶이지 않는다. '착한 일'은 주제의 지시문에만 있다.
    expect(messages('santa')[0].content).not.toContain('착한 일')
    const natal = buildMessages({ theme: 'natal', preview: false, charts: [chart], part: 'opening', persona: 'santa' })
    expect(natal[0].content).toContain('산타 규칙')
    expect(natal[1].content).not.toContain('착한 일')
    // 미리보기의 여는 말은 한 문장이라 인사와 대추야자 안내를 같이 청한다.
    expect(messages('santa', true)[1].content).toContain('대추야자 없이 짧게 본다는 말도 같은 문장에 잇는다')
  })

  it('does not change the default prompt, and keeps its own cache entries apart', async () => {
    expect(sha256(JSON.stringify(promptCorpus()))).toBe(BASELINE_PROMPTS_SHA256)
    const cache = new MemoryCache()
    const args = { theme: 'santa-gift' as const, preview: true, charts: [chart], provider: new MockProvider(), cache, ttlSeconds: 60, rates: {} as never, log: () => {} }
    expect((await generateReading({ ...args, persona: 'yeoul' })).cache).toBe('miss')
    expect((await generateReading({ ...args, persona: 'santa' })).cache).toBe('miss')
    expect((await generateReading({ ...args, persona: 'santa' })).cache).toBe('hit')
  })

  it('lets a laugh, a greeting and one 🎄 through in the intro, and still rejects a Hanja line', async () => {
    const mock = new MockProvider()
    const reply = (change: (reading: Reading) => Reading): LlmProvider => ({
      id: 'mock',
      model: 'santa',
      async complete(request) {
        const good = await mock.complete(request)
        return { ...good, text: JSON.stringify(change(JSON.parse(good.text) as Reading)) }
      },
    })
    const base = { theme: 'santa-gift' as const, preview: true, charts: [chart], cache: new MemoryCache(), persona: 'santa' as const, ttlSeconds: 60, rates: {} as never, log: () => {} }
    const greeted = await generateReading({
      ...base,
      provider: reply((reading) => ({ ...reading, intro: '호호호! 메리 크리스마스~ 🎄 올해는 착한 일을 많이 했는지 한 번 볼까요?' })),
    })
    expect(greeted.reading.intro).toBe('호호호! 메리 크리스마스~ 🎄 올해는 착한 일을 많이 했는지 한 번 볼까요?')
    expect(greeted.attempts).toBe(1)
    await expect(
      generateReading({ ...base, cache: new MemoryCache(), provider: reply((reading) => ({ ...reading, summary: '일간이 강해서 좋아요. 甲木이 많아요.' })) }),
    ).rejects.toBeInstanceOf(ReadingError)
  })

  it('passes the long santa-gift reading in parts for an adult and a child, with the mock voice', async () => {
    for (const who of [person, child]) {
      const outcome = await generateReading({
        theme: 'santa-gift',
        preview: false,
        charts: [calculateChart(who)],
        provider: new MockProvider(),
        cache: new MemoryCache(),
        persona: 'santa',
        ttlSeconds: 60,
        rates: {} as never,
        log: () => {},
      })
      expect(outcome.reading.sections.map((section) => section.title)).toEqual(['타고난 결', '올해의 착한 일', '눈감아 줄 일', '산타의 선물', '새해 소원'])
    }
  })
})
