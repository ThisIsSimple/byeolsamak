/**
 * 이론 설명(용어집)의 모양. GET /v1/glossary가 그대로 내보내고, 화면은 만세력 칸의 이름으로 찾아 연다.
 * 키는 `${group}:${name}`이다. name은 엔진이 내는 낱말과 같다(예: stage:장생, sinsal12:역마살, stem:戊, tengod:편관).
 *
 * 글은 사람이 한 번 써서 고정한 콘텐츠다. 손님마다 모델이 쓰지 않는다. 다른 사이트의 문장을 옮기지 않는다.
 */
export const GLOSSARY_GROUPS = ['topic', 'element', 'stem', 'branch', 'tengod', 'stage', 'sinsal12', 'relation', 'sinsal'] as const
export type GlossaryGroup = (typeof GLOSSARY_GROUPS)[number]

export interface GlossaryEntry {
  /** `${group}:${name}`. */
  id: string
  group: GlossaryGroup
  /** 화면의 제목. 보통 name과 같다(예: '장생', '戊', '역마살'). */
  title: string
  /** 한자나 다른 이름(예: '長生', '무토', '驛馬殺'). 없으면 뺀다. */
  aside?: string
  /** 짧은 요약 2~4줄. 한 줄에 60자 이내. 해요체. */
  points: string[]
  /** 자세히 보기 본문. 공백 포함 250~650자. 해요체. 문단은 빈 줄(\n\n)로 나눈다. */
  body: string
}
