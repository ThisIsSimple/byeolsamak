/**
 * 이론 설명(용어집). GET /v1/glossary가 이 목록을 그대로 내보낸다. 손님마다 바뀌지 않는 고정 콘텐츠다.
 * 키는 `${group}:${name}`이고, name은 만세력 응답의 낱말과 같다(stage:장생, sinsal12:역마살, tengod:편관 …).
 * 글을 고치면 test/glossary.test.ts의 길이·말투 검사를 통과해야 한다.
 */
import { GLOSSARY_A } from './glossary-a.js'
import { GLOSSARY_B } from './glossary-b.js'
import type { GlossaryEntry, GlossaryGroup } from './glossary-types.js'

export type { GlossaryEntry, GlossaryGroup } from './glossary-types.js'
export { GLOSSARY_GROUPS } from './glossary-types.js'

export const GLOSSARY: GlossaryEntry[] = [...GLOSSARY_A, ...GLOSSARY_B]

/** 콘텐츠가 바뀌면 올린다. 응답에 실려 화면이 캐시를 버릴 때 쓴다. */
export const GLOSSARY_VERSION = 'glossary-1'

/** 묶음의 화면 이름. GLOSSARY_GROUPS의 순서대로 보여 준다. */
export const GLOSSARY_GROUP_TITLES: Record<GlossaryGroup, string> = {
  topic: '기본',
  element: '오행',
  stem: '천간',
  branch: '지지',
  tengod: '십성',
  stage: '12운성',
  sinsal12: '12신살',
  relation: '합·충·형·파·해',
  sinsal: '신살과 길성',
}
