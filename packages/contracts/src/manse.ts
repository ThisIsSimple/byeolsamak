import { z } from 'zod'
import { chartViewSchema } from './response.js'

/**
 * 만세력(`POST /v1/manse`)과 용어 풀이(`GET /v1/glossary`)의 응답. 오늘의 운세 점수는 today-score.ts.
 * 값은 모두 엔진(packages/saju-engine)이 계산한다. 규칙은 docs/manse.md.
 * 받은 개인 정보(닉네임, 성별, 생년월일, 시간, 출생지)와 거기서 나온 날짜·시각은 싣지 않는다. 대운은 나이만 싣는다.
 */
const element = z.enum(['목', '화', '토', '금', '수'])
const group = z.enum(['비겁', '식상', '재성', '관성', '인성'])
const position = z.enum(['year', 'month', 'day', 'hour'])
const layer = z.enum(['stem', 'branch'])

const manseCharSchema = z.object({
  hanja: z.string(),
  ko: z.string(),
  element,
  yinYang: z.enum(['양', '음']),
  /** 일간 기준 십성. 일주의 천간은 '일간'. */
  tenGod: z.string(),
})

export const mansePillarSchema = z.object({
  hanja: z.string(),
  ko: z.string(),
  stem: manseCharSchema,
  branch: manseCharSchema,
  /** 지지 속 천간. 여기·중기·정기 순서. */
  hiddenStems: z.array(z.object({ hanja: z.string(), ko: z.string(), element, tenGod: z.string() })),
  /** 일간이 이 지지에서 맞는 12운성. */
  stage: z.string(),
  /** 연지 기준 12신살. */
  sinsal12: z.string(),
  /** 이 지지가 공망(일주 기준)인가. */
  void: z.boolean(),
})

export const relationSchema = z.object({
  kind: z.enum(['천간합', '천간충', '육합', '삼합', '반합', '방합', '충', '형', '파', '해', '원진']),
  layer,
  positions: z.array(position),
  chars: z.array(z.string()),
  /** 합이 되는 오행(천간합, 육합, 삼합, 반합, 방합). */
  element: element.optional(),
  /** 무엇을 보고 그렇게 읽었는지 한 줄. */
  rule: z.string(),
})

export const sinsalMarkSchema = z.object({
  name: z.string(),
  position,
  layer: z.enum(['stem', 'branch', 'pillar']),
  hanja: z.string(),
  basis: z.string(),
})

const luckCell = z.object({ hanja: z.string(), ko: z.string(), tenGodStem: z.string(), tenGodBranch: z.string(), stage: z.string() })

export const manseSchema = z.object({
  profile: z.object({
    dayElement: element,
    iljuAnimal: z.object({ name: z.string(), color: z.string(), animal: z.string() }),
    nature: z.object({ tenGod: z.string(), basis: z.string() }),
  }),
  pillars: z.object({ year: mansePillarSchema, month: mansePillarSchema, day: mansePillarSchema, hour: mansePillarSchema.nullable() }),
  voidBranches: z.array(z.object({ hanja: z.string(), ko: z.string() })),
  relations: z.array(relationSchema),
  sinsal: z.array(sinsalMarkSchema),
  elements: z.array(
    z.object({ element, count: z.number(), ratio: z.number(), group, level: z.enum(['없음', '부족', '적당', '많음', '과다']) }),
  ),
  tenGods: z.array(z.object({ name: z.string(), group, count: z.number(), ratio: z.number() })),
  strength: z.object({
    score: z.number(),
    label: z.enum(['극신약', '신약', '중화', '신강', '극신강']),
    factors: z.array(
      z.object({ position, layer, hanja: z.string(), element, group, helps: z.boolean(), weight: z.number() }),
    ),
    favorable: z.array(group),
    unfavorable: z.array(group),
  }),
  /** 대운. 시작 나이와 각 대운의 나이만 싣는다(연도는 싣지 않는다). */
  daeun: z.object({
    forward: z.boolean(),
    label: z.enum(['순행', '역행']),
    startAge: z.number(),
    pillars: z.array(luckCell.extend({ age: z.number() })),
  }),
  /** 기준 해(on) 앞 5년부터 뒤 4년까지 열 해. */
  seun: z.array(luckCell.extend({ year: z.number() })),
  /** 기준 해의 열두 절월. month는 양력 달, term은 그 달을 여는 절기. */
  wolun: z.object({ year: z.number(), months: z.array(luckCell.extend({ month: z.number(), term: z.string() })) }),
})

export const manseResponseSchema = z.object({
  requestId: z.string(),
  /** 세운·월운의 기준 날짜(한국 날짜). 생일이 아니다. */
  on: z.string(),
  environment: z.enum(['production', 'sandbox']).optional(),
  charts: z.array(chartViewSchema).length(1),
  manse: manseSchema,
})

/* ── 용어 풀이 ───────────────────────────────────── */

export const glossaryEntrySchema = z.object({
  id: z.string(),
  group: z.string(),
  title: z.string(),
  aside: z.string().optional(),
  points: z.array(z.string()),
  body: z.string(),
})

export const glossaryResponseSchema = z.object({
  version: z.string(),
  groups: z.array(z.object({ id: z.string(), title: z.string() })),
  entries: z.array(glossaryEntrySchema),
})

export type MansePillarView = z.infer<typeof mansePillarSchema>
export type RelationView = z.infer<typeof relationSchema>
export type SinsalMarkView = z.infer<typeof sinsalMarkSchema>
export type ManseView = z.infer<typeof manseSchema>
export type ManseResponse = z.infer<typeof manseResponseSchema>
export type GlossaryEntryView = z.infer<typeof glossaryEntrySchema>
export type GlossaryResponse = z.infer<typeof glossaryResponseSchema>
