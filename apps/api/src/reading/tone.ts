import type { Chart } from '@byeolsamak/saju-engine'
import type { Reading } from './schema.js'

/**
 * 겁주는 예언과 단정. 최소 목록이다. 넓히면 재시도가 늘어 지연이 나빠진다.
 * 낱말 하나가 아니라 '나쁜 일 + 일어난다'는 꼴만 잡는다.
 * "건강을 챙겨요", "사고가 나지 않게 조심해요", "예리한 사고를 도와요"는 통과다.
 * 실제 Gemini 출력 19건(2026-12-01)에서는 '소화기 계통이 둔해질 수 있으니' 한 건만 걸린다.
 */
const FEAR_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /(죽음|사망|단명|요절|목숨을 잃)/, label: '죽음' },
  { pattern: /(?<![가-힣])(암|뇌졸중|심근경색|치매|우울증|공황장애|당뇨병?|불임)(이|가|을|를|에|으로|\s|,|\.)/, label: '병명' },
  { pattern: /(소화기|위장|심혈관|호흡기|혈압|자궁|생식기)[^.!?\n]{0,14}(약해|둔해|나빠|탈이|질환|문제|이상)/, label: '신체 부위 진단' },
  { pattern: /(큰\s?병|중병|불치병?|수술)(이|을|를|에)?\s?(걸[리려릴린]|나요|납니다|생[기겨길긴깁]|받[게을]|하게 [되돼될]|찾아[와오올옵]|닥[치쳐칠]|예상|보여요)/, label: '병·수술 예언' },
  { pattern: /(교통사고|큰\s?사고|대형\s?사고|사고)(가|를)?\s?(나요|납니다|날 거|날 수|생[겨길깁]|당[해할합]|일어[나날납])/, label: '사고 예언' },
  { pattern: /(이혼|파혼|사별)(을|를)?\s?(해요|합니다|하게 돼요|하게 됩니다|할 거|할 수|당해요|당합니다|수가|운이)/, label: '이혼 예언' },
  { pattern: /(파산|(?<![가-힣])부도(가|를|\s?나)|망해요|망합니다|망할 거|쫄딱)/, label: '파산 예언' },
  { pattern: /(감옥|구속|소송에서 져|패소)/, label: '송사 예언' },
  { pattern: /(반드시|무조건|틀림없이|100%|백 퍼센트)/, label: '단정' },
]

/** 본문(summary, sections, months, 점수 설명)에 '~니다'로 끝나는 문장이 이만큼 있으면 해요체가 아니다. 한두 개는 넘긴다. */
const FORMAL_ENDING_LIMIT = 3
const FORMAL_ENDING = /니다(?=[.!?…"'\s]|$)/g

/** 겁주는 예언과 단정의 첫 번째 것. 주제 풀이(checkTone)와 일일 풀이(daily.ts)가 같은 목록을 쓴다. */
export function findFear(text: string): { found: string; label: string } | null {
  for (const { pattern, label } of FEAR_PATTERNS) {
    const found = pattern.exec(text)
    if (found) return { found: found[0].trim(), label }
  }
  return null
}

export function checkTone(reading: Reading, _charts: Chart[]): { ok: true } | { ok: false; reason: string } {
  const body = [
    reading.summary,
    ...reading.sections.flatMap((section) => [section.title, section.body]),
    ...reading.scores.flatMap((score) => [score.label, score.note ?? '']),
    ...(reading.months ?? []).flatMap((month) => [month.keyword, month.body]),
  ].join('\n')
  const text = [reading.intro, body, reading.outro, reading.lucky.item].join('\n')
  const fear = findFear(text)
  if (fear) {
    return {
      ok: false,
      reason: `'${fear.found}'(${fear.label})처럼 겁주거나 단정하는 표현이 있다. 예언하거나 진단하지 말고, 조심할 때와 방법을 부드럽게 적는다.`,
    }
  }
  const formal = body.match(FORMAL_ENDING)?.length ?? 0
  if (formal >= FORMAL_ENDING_LIMIT) {
    return {
      ok: false,
      reason: `본문에 '~니다'로 끝나는 문장이 ${formal}개 있다. summary, sections, months, scores의 note를 모두 해요체(~해요, ~예요, ~돼요)로 쓴다.`,
    }
  }
  return { ok: true }
}
