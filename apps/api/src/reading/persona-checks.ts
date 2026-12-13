import type { Chart } from '@byeolsamak/saju-engine'
import type { PersonaId } from './personas.js'
import type { ReadingPart } from './schema.js'

type CheckResult = { ok: true } | { ok: false; reason: string; logReason?: string }
export type ReadingCheck = (reading: ReadingPart, charts: Chart[]) => CheckResult

/**
 * 사락 풀이의 문장 검사. docs/personas/sarak.md의 '하면 안 되는 말'과 말투 규칙을 정규식으로 옮긴 것이다.
 * persona가 sarak일 때만 돈다. 기본 페르소나의 풀이에는 닿지 않는다(personaChecks).
 * 어기면 프로덕션은 이유를 붙여 한 번 다시 쓰게 하고, 또 어기면 502 invalid_model_output이다. 문장을 잘라 내거나 고쳐서 내보내지 않는다.
 *
 * 낱말 목록은 좁게 잡았다. 넓히면 멀쩡한 문장이 걸려 재시도가 늘어난다. 헷갈리는 낱말은 뺐다:
 * '상관'(상관없이), '지지'(지지해요), '정인', '살'(햇살, 살다)은 사주 용어로도 쓰이지만 한 글자·두 글자 일반어와 겹쳐 따로 잡지 않는다.
 * 문서의 근거 표시: 결정 / 화면 / 제안. 제안 규칙은 운영자 확인을 기다린다(persona-voice.ts의 주석과 같은 목록).
 */
const SARAK_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  // 제안: 부호는 마침표와 쉼표만.
  { pattern: /[!?！？…‥'"‘’“”「」『』〈〉《》~～^*]|\.{2,}/u, label: '마침표와 쉼표 밖의 부호' },
  { pattern: /\p{Extended_Pictographic}/u, label: '이모지' },
  // 화면: 한자와 전문 용어를 쓰지 않는다. 다섯 기운은 우리말로 부른다.
  { pattern: /\p{Script=Han}/u, label: '한자' },
  // 결정: 그 언어의 표준말. 한국어 풀이에 가나를 섞지 않는다.
  { pattern: /[぀-ヿ]/u, label: '일본어 글자' },
  { pattern: /오행|(?<![가-힣])[목화토금수](?:의\s?기운|\s?기운|\s?\d)|목\s?[·,]\s?화\s?[·,]\s?토/, label: '목·화·토·금·수(나무, 불, 흙, 쇠, 물로 쓴다)' },
  {
    pattern:
      /일간|일주(?!일)|월주|연주(?![하해회를])|시주|사주팔자|십신|십성|비견|겁재|식신|편재|정재|편관|정관|편인|용신|격국|대운|월운|세운(?:이|은|의|과|에서|\s흐름|\s기준)|관살|지장간|신살|원국|명식|간지(?!럽|러)|천간|공망/,
    label: '전문 용어',
  },
  // 화면: 부르지 않는다. 이름, ~님, 당신, 너, 손님 없이 주어를 생략한다.
  { pattern: /손님|당신|그대(?!로)|(?<![가-힣])(?:너는|너를|너의|너에게|네가|니가)(?![가-힣])|[가-힣A-Za-z0-9]님(?=[은이을께의에도과,.\s]|$)/, label: '이름·호칭·2인칭' },
  // 제안: 사락 자신도 저, 나라고 하지 않는다. 문서 3절: 누가 썼는지 말하지 않는다.
  { pattern: /(?<![가-힣])(?:저는|저도|제가|저의|저희|내가|나의)(?![가-힣])|인공지능|(?<![A-Za-z])AI(?![A-Za-z])|직접 풀었/, label: '사락 자신을 가리키는 말·누가 썼는지' },
  // 화면: 해요체. 합쇼체를 쓰지 않는다.
  { pattern: /니다(?=[.,\s]|$)|십시오/m, label: '합쇼체' },
  // 화면: 시키지 않는다.
  { pattern: /세요(?![가-힣])|야\s?(?:해요|돼요|되어요|해|돼)(?![가-힣])/, label: '시키는 말(~하세요, ~해야 해요)' },
  // 결정: 앞날을 단정하지 않는다.
  { pattern: /반드시|틀림없이|무조건|게\s?돼요|게\s?될/, label: '단정하는 예언' },
  // 결정: 겁주지 않는다.
  {
    pattern: /흉(?!내)|액운|구설|손재수|(?:역마|도화|백호|원진|귀문|망신|삼)살|살이 끼|(?<![가-힣])사고(?!방식|력)|조심하지 않으면/,
    label: '겁주는 말',
  },
  // 제안: 건강, 질병, 죽음, 임신.
  { pattern: /건강|질병|질환|병원|위장|혈압|통증|수술|죽음|사망|임신|출산/, label: '건강·질병·죽음·임신' },
  // 제안: 돈, 투자, 시험, 취업, 계약, 소송의 결과.
  { pattern: /금전|재물|투자|주식|복권|계약|소송|취업|이직|합격|면접|승진|시험(?! 삼아)|돈이 (?:들어|나가|생기|모이)/, label: '돈·투자·시험·취업·계약·소송' },
  // 제안: 연애 상대, 만남과 이별의 예언.
  { pattern: /인연이 (?:나타|찾아|들어|닿)|새 인연|이별|헤어지|결혼|고백을 받/, label: '만남과 이별의 예언' },
  // 결정: 값을 받는 장면이 없다. 판매와 출시를 말하지 않는다.
  { pattern: /결제|가격|유료|요금|구매|구입|본편|자세한 풀이|전체 풀이|\d[\d,]*\s?원(?![가-힣])|브랜드|매장|쇼핑|장만하/, label: '값·결제·유료 풀이·상품' },
  // 제안: 점수, 순위, 행운의 숫자와 방향.
  { pattern: /점수|(?<!우선\s?)순위|등급|\d+\s?점(?![가-힣])|행운의/, label: '점수·순위·행운의 숫자와 방향' },
  // 결정: 느리고 낮은 말투. 과장하지 않는다.
  { pattern: /최고의|최고예요|대박|역대급|완벽한 (?:날|하루)/, label: '과장' },
  // 제안: 결의 이름과 '추구미'. 츠구미 월드의 낱말은 고정 대사의 몫이다.
  { pattern: /추구미|츠구미|연구소|연구원|입주|꼬마|(?:호숫가|서점 골목|온실)의?\s?결|의 결이 (?:잘 )?어울/, label: '결의 이름·츠구미 월드의 낱말' },
  // 문서 3절: 날짜는 화면이 적는다.
  { pattern: /\d{2,4}\s?년|\d{1,2}\s?월(?![가-힣])|\d{1,2}\s?일(?![가-힣])|(?<!\d)(?:19|20)\d\d(?!\d)/, label: '날짜와 해' },
  // 제안: '오늘은'으로 시작하지 않는다.
  { pattern: /(?:^|[.]\s*)오늘은/m, label: "'오늘은'으로 시작하는 문장" },
  // 제안: 태어난 시각을 모른다는 말은 caveats의 몫이다.
  { pattern: /(?:시각|시간)을? (?:몰라|모르|알 수 없)|태어난 (?:시각|시간)이 없/, label: '태어난 시각을 모른다는 말' },
  // 화면: 생김새는 화면의 몫이다.
  { pattern: /두건|코발트|머스터드|반쯤 감은/, label: '사락의 생김새' },
]

/** 제안: 모래의 비유는 한 풀이에 한 번까지(별 모래, 모래판 포함). */
const SAND_LIMIT = 1

/** 사락의 문장이 들어가는 칸. factLine은 서버가 만든 사실 줄이라 보지 않는다. */
function sarakProse(reading: ReadingPart): { phrases: string[]; sentences: string[] } {
  const sections = reading.sections ?? []
  const scores = reading.scores ?? []
  const months = reading.months ?? []
  const sentences = [
    reading.intro ?? '',
    reading.summary ?? '',
    ...sections.map((section) => section.body),
    ...scores.map((score) => score.note ?? ''),
    ...months.map((month) => month.body),
    reading.outro ?? '',
  ].filter((text) => text !== '')
  const phrases = [
    ...sentences,
    ...sections.map((section) => section.title),
    ...scores.map((score) => score.label),
    ...months.map((month) => month.keyword),
    ...(reading.lucky ? [reading.lucky.item] : []),
  ]
  return { phrases, sentences }
}

/** '~ㄹ 거예요'(할 거예요, 될 거예요). 앞 글자의 받침이 ㄹ일 때만 잡는다. '이런 거예요'는 지나간다. */
function certainFuture(text: string): string | null {
  for (const match of text.matchAll(/([가-힣])\s?거예요/g)) {
    if ((match[1].charCodeAt(0) - 0xac00) % 28 === 8) return match[0]
  }
  return null
}

export const checkSarak: ReadingCheck = (reading) => {
  const { phrases, sentences } = sarakProse(reading)
  return checkSarakText(phrases, sentences)
}

/**
 * 사락 규칙을 글 묶음에 적용한다. phrases는 낱말 검사를 받는 모든 칸, sentences는 그 가운데 문장으로 끝나야 하는 칸이다.
 * 주제 풀이(checkSarak)와 일일 풀이의 line·body(daily.ts)가 같이 쓴다.
 */
export function checkSarakText(phrases: string[], sentences: string[]): CheckResult {
  for (const text of phrases) {
    for (const { pattern, label } of SARAK_PATTERNS) {
      const found = pattern.exec(text)
      if (found) return { ok: false, reason: `사락의 문장에 쓰지 않는 표현이 있다: '${found[0].trim()}'(${label}). 그 표현 없이 다시 쓴다.` }
    }
    const future = certainFuture(text)
    if (future) return { ok: false, reason: `사락의 문장에 쓰지 않는 표현이 있다: '${future}'(단정하는 예언). '~는 날이에요', '~하면 좋아요'처럼 다시 쓴다.` }
  }
  // 화면: 해요체. 문장 칸의 모든 문장은 '요'로 끝난다(반말과 명사로 끊는 문장을 같이 잡는다).
  for (const text of sentences) {
    const loose = text
      .split('.')
      .map((sentence) => sentence.trim())
      .find((sentence) => sentence !== '' && !sentence.endsWith('요'))
    if (loose !== undefined) return { ok: false, reason: `해요체로 끝나지 않는 문장이 있다: '${loose.slice(0, 40)}'. 모든 문장을 '~요.'로 끝낸다.` }
  }
  const sand = phrases.join('\n').match(/모래/g)?.length ?? 0
  if (sand > SAND_LIMIT) return { ok: false, reason: `모래의 비유가 ${sand}번 나온다. 풀이 하나에 한 번까지만 쓴다.` }
  return { ok: true }
}

const PERSONA_CHECKS: Partial<Record<PersonaId, ReadingCheck[]>> = { sarak: [checkSarak] }

/** 공통 검사(미성년·간지·절입·말투) 뒤에 도는 페르소나 전용 검사. 기본 페르소나에는 없다. 모델이 쓴 기본 풀이의 쉬운 말 검사(plain.ts)는 service.ts가 따로 돌린다. */
export function personaChecks(persona: PersonaId): ReadingCheck[] {
  return PERSONA_CHECKS[persona] ?? []
}
