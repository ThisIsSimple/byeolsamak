import type { PairRelationship } from '@byeolsamak/contracts'
import type { Chart } from '@byeolsamak/saju-engine'
import type { ReadingPart } from './schema.js'
import { collectText } from './text.js'
import { pairRelationshipOf } from './themes.js'

/**
 * 연인이 아닌 사이를 골랐는데 연애 이야기가 나오면 다시 쓰게 한다. 가족이나 동료의 풀이에 연애 말이 섞이는 것을 막는다.
 * 앞 글자를 보는 까닭: '인연인', '우연인', '업데이트'는 다른 말이다. '배우자'는 '함께 배우자'와 겹쳐 넣지 않는다.
 */
const ROMANCE_WORD = /연애|결혼|(?<![가-힣])(?:연인|애인|데이트|썸(?!네|머))/

export function checkRelationship(
  reading: ReadingPart,
  charts: Chart[],
  relationship: PairRelationship | undefined,
): { ok: true } | { ok: false; reason: string; logReason: string } {
  const effective = pairRelationshipOf(relationship, charts)
  if (!effective || effective === 'lover') return { ok: true }
  const found = collectText(reading).match(ROMANCE_WORD)
  if (!found) return { ok: true }
  return {
    ok: false,
    reason: `두 사람은 연인이 아니다. '${found[0]}'처럼 연애하는 사이의 표현을 빼고 다시 쓴다.`,
    // 손님이 고른 사이는 로그에도 남기지 않는다.
    logReason: '고른 사이에 맞지 않는 표현이 있다.',
  }
}
