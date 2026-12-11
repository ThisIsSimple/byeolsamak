import { TODAY_FORTUNE, type TodayFortuneBody, type TodayFortuneDraft, type TodaySchedule } from '@byeolsamak/contracts'
import { calculateDailyChart, calculateToday } from '@byeolsamak/saju-engine'
import { checkDaily, dailyBirthRequest, type DailyFacts } from './daily.js'
import { type PersonaId } from './personas.js'
import { ELEMENT_WORD, SUITS, type ElementKey } from './sarak-sample.js'
import { checkPillarAndElementClaims } from './claims.js'
import { todaySections } from './themes.js'
import { extraTodaySections, formatZodError, todayModelSchema, type Reading } from './schema.js'

const koreanDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' })

export function todayFortuneFacts(input: TodayFortuneBody, now = Date.now()) {
  const on = input.on ?? koreanDate.format(now)
  const today = calculateToday(on)
  const chart = calculateDailyChart(dailyBirthRequest(input.person), input.options)
  return { on, today, chart }
}

export function todayBasis({ chart, today }: DailyFacts): string {
  const born = chart.pillars.day.stem
  const day = today.pillar
  return `내 일간 ${born.hanja}(${born.ko}) · ${born.element} / 오늘 일진 ${day.hanja}(${day.ko}) · 천간 ${day.stem.element}, 지지 ${day.branch.element}`
}

export function todayContext(facts: DailyFacts, schedule: TodaySchedule, preview: boolean, persona: PersonaId) {
  const born = facts.chart.pillars.day.stem
  return {
    theme: TODAY_FORTUNE.id, schedule, preview, persona,
    born: ELEMENT_WORD[born.element as ElementKey],
    day: ELEMENT_WORD[facts.today.element],
    basis: todayBasis(facts),
  }
}
export type TodayContext = ReturnType<typeof todayContext>

export type TodayDraft = TodayFortuneDraft & { sections?: Reading['sections'] }

export function validateToday(value: unknown, facts: DailyFacts, persona: PersonaId, preview: boolean) {
  const parsed = todayModelSchema(preview).safeParse(value)
  if (!parsed.success) return { ok: false as const, reason: formatZodError(parsed.error) }
  const draft: TodayDraft = parsed.data
  const prose = [draft.body, draft.action, ...(draft.sections ?? []).flatMap(s => [s.title, s.body])].join('\n')
  const text = [draft.line, prose].join('\n')
  const checked = checkDaily({ line: draft.line, body: prose }, facts, persona)
  if (!checked.ok) return checked
  const claims = checkPillarAndElementClaims(text, [facts.chart])
  if (!claims.ok) return claims
  if (/대출|연애|투자|계약|합격|불합격/.test(text)) return { ok: false as const, reason: '일상의 행동만 다루고 연애, 투자, 계약, 시험 결과는 말하지 않는다.' }
  return { ok: true as const, draft }
}

type TodaySampleVoice = {
  line: (context: TodayContext) => string
  detail: (context: TodayContext) => string
  schedule: Record<TodaySchedule, [advice: string, action: string]>
}

const sampleVoices: Record<PersonaId, TodaySampleVoice> = {
  yeoul: {
    line: ({ born, day }) => `타고난 ${born}의 기운에 ${day}의 기운이 닿는 날이에요.`,
    detail: () => '한꺼번에 다 하려 하면 어디까지 왔는지 살피기 어려워요. 작은 일 하나에 충분히 시간을 두고 다음 걸음을 골라도 좋아요.',
    schedule: {
      presentation: ['준비한 내용을 내 말로 풀어 보는 데 시간을 써 봐요.', '자료를 덮고 가장 중요한 한 문장을 소리 내어 말해 봐요.'],
      meeting: ['만남에서는 궁금했던 이야기를 천천히 들어 봐요.', '안부를 물은 뒤 대답에서 궁금한 점 하나를 더 물어봐요.'],
      backlog: ['쌓인 일 가운데 끝이 보이는 일부터 골라 봐요.', '오늘 마칠 일 한 가지를 종이에 적어 책상 위에 놓아 봐요.'],
      rest: ['쉬는 시간에는 잠시 눈앞의 일에서 손을 떼어 봐요.', '휴대폰을 내려놓고 창밖의 풍경을 잠시 바라봐요.'],
      none: ['익숙한 일 하나에 마음을 모아 봐요.', '하루를 마칠 때 기억하고 싶은 장면을 한 줄 적어 봐요.'],
    },
  },
  bamnuni: {
    line: ({ born, day }) => `타고난 ${born}의 기운에 ${day}의 기운이 닿는 날이에요.`,
    detail: () => '여러 일을 한꺼번에 쥐면 하나도 끝나지 않아요. 오늘 끝낼 일 하나만 정해서 그것부터 마치세요.',
    schedule: {
      presentation: ['준비한 내용을 외우지 말고 내 말로 풀어 보세요.', '자료를 덮고 가장 중요한 한 문장을 소리 내어 말해 보세요.'],
      meeting: ['말하기 전에 상대의 말을 끝까지 들으세요.', '대답을 듣고 궁금한 점 하나를 꼭 물어보세요.'],
      backlog: ['쌓인 일 중 십 분 안에 끝나는 것부터 치우세요.', '오늘 마칠 일 한 가지를 종이에 적어 책상 위에 놓으세요.'],
      rest: ['쉬는 날은 쉬는 데 쓰세요. 일 생각은 접어 두세요.', '휴대폰을 내려놓고 삼십 분만 창밖을 보세요.'],
      none: ['익숙한 일 하나에 마음을 모으세요.', '하루를 마칠 때 기억하고 싶은 장면을 한 줄 적어 보세요.'],
    },
  },
  santa: {
    line: ({ born, day }) => `호호호, 타고난 ${born}의 기운에 ${day}의 기운이 닿는 날이에요.`,
    detail: () => '한꺼번에 다 하려 하면 어디까지 왔는지 살피기 어려워요. 작은 일 하나에 충분히 시간을 두고 다음 걸음을 골라도 좋아요.',
    schedule: {
      presentation: ['준비한 내용을 내 말로 풀어 보는 데 시간을 써 봐요.', '자료를 덮고 가장 중요한 한 문장을 소리 내어 말해 봐요.'],
      meeting: ['만남에서는 궁금했던 이야기를 천천히 들어 봐요.', '안부를 물은 뒤 대답에서 궁금한 점 하나를 더 물어봐요.'],
      backlog: ['쌓인 일 가운데 끝이 보이는 일부터 골라 봐요.', '오늘 마칠 일 한 가지를 종이에 적어 책상 위에 놓아 봐요.'],
      rest: ['쉬는 시간에는 잠시 눈앞의 일에서 손을 떼어 봐요.', '휴대폰을 내려놓고 창밖의 풍경을 잠시 바라봐요.'],
      none: ['익숙한 일 하나에 마음을 모아 봐요.', '하루를 마칠 때 기억하고 싶은 장면을 한 줄 적어 봐요.'],
    },
  },
  sarak: {
    line: ({ day }) => `${day}의 기운이 드는 날이에요. ${SUITS[day][0]}.`,
    detail: ({ born, day }) => born === day
      ? `타고난 ${born}의 기운이 겹쳐요. 손에 익은 것 하나를 곁에 두면 편안해요.`
      : `타고난 ${born}의 기운에 ${day}의 기운이 닿아요. 서두르지 않아도 좋아요.`,
    schedule: {
      presentation: ['말과 말 사이에 조금 틈을 두면 좋아요.', '첫 문장을 천천히 소리 내어 읽어 보면 좋아요.'],
      meeting: ['말이 잠깐 끊겨도 편안한 날이에요.', '자리를 뜨기 전에 마음에 남은 말 한마디를 조용히 되짚어 보면 좋아요.'],
      backlog: ['손에 익은 일부터 건드리면 흐트러진 자리가 조금씩 드러나요.', '가장 가까이 놓인 종이 한 장부터 제자리에 두면 좋아요.'],
      rest: ['가만히 머물 자리가 어울려요.', '기대기 편한 자리에 앉아 잠시 눈을 감아 보면 좋아요.'],
      none: ['익숙한 것에 천천히 눈길이 가는 날이에요.', '늘 쓰는 작은 물건 하나를 손에 쥐고 질감을 느껴 보면 좋아요.'],
    },
  },
}

export function sampleToday(context: TodayContext): TodayDraft {
  const voice = sampleVoices[context.persona]
  const [advice, action] = voice.schedule[context.schedule]
  const extra = extraTodaySections(context.preview)
  return {
    line: voice.line(context),
    body: context.preview ? advice : `${advice} ${voice.detail(context)}`,
    action,
    ...(extra.length ? { sections: extra.map(({ id, title }) => ({ id, title, body: advice })) } : {}),
  }
}

/** 기존 body·action 필드를 유지하고, 화면용 섹션은 설정 순서로 조립한다. */
export function finishToday(draft: TodayDraft, basis: string, preview: boolean) {
  const { line, body, action } = draft
  const byId = new Map(draft.sections?.map(section => [section.id, section.body]))
  byId.set('body', body)
  byId.set('action', action)
  const sections = todaySections(preview).map(({ id, title }) => ({ id, title, body: byId.get(id)! }))
  return { line, body, action, basis, sections }
}
