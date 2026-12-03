/**
 * 만세력 표. 간지는 manseryeok이 만들고, 여기 표는 그 글자에서 이름을 찾는 일만 한다.
 * 규칙과 학파 선택은 docs/manse.md에 적는다. 표를 고치면 CALC_VERSION을 올린다.
 */
import type { FiveElement } from 'manseryeok'

export const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const
export const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const
export type Stem = (typeof STEMS)[number]
export type Branch = (typeof BRANCHES)[number]

export const STEM_KO: Record<Stem, string> = { 甲: '갑', 乙: '을', 丙: '병', 丁: '정', 戊: '무', 己: '기', 庚: '경', 辛: '신', 壬: '임', 癸: '계' }
export const BRANCH_KO: Record<Branch, string> = {
  子: '자', 丑: '축', 寅: '인', 卯: '묘', 辰: '진', 巳: '사', 午: '오', 未: '미', 申: '신', 酉: '유', 戌: '술', 亥: '해',
}

export const STEM_ELEMENT: Record<Stem, FiveElement> = {
  甲: '목', 乙: '목', 丙: '화', 丁: '화', 戊: '토', 己: '토', 庚: '금', 辛: '금', 壬: '수', 癸: '수',
}
/** 지지 본기의 오행. */
export const BRANCH_ELEMENT: Record<Branch, FiveElement> = {
  子: '수', 丑: '토', 寅: '목', 卯: '목', 辰: '토', 巳: '화', 午: '화', 未: '토', 申: '금', 酉: '금', 戌: '토', 亥: '수',
}
export const isYangStem = (stem: Stem) => STEMS.indexOf(stem) % 2 === 0

export const ELEMENTS: FiveElement[] = ['목', '화', '토', '금', '수']
/** a가 b를 낳는다(상생). */
export const generates = (a: FiveElement, b: FiveElement) => ELEMENTS[(ELEMENTS.indexOf(a) + 1) % 5] === b
/** a가 b를 이긴다(상극). */
export const controls = (a: FiveElement, b: FiveElement) => ELEMENTS[(ELEMENTS.indexOf(a) + 2) % 5] === b

/** 일간에서 본 오행의 자리(십성의 다섯 갈래). */
export type TenGodGroup = '비겁' | '식상' | '재성' | '관성' | '인성'
export const TEN_GOD_GROUPS: TenGodGroup[] = ['비겁', '식상', '재성', '관성', '인성']
export function groupOf(dayElement: FiveElement, element: FiveElement): TenGodGroup {
  if (element === dayElement) return '비겁'
  if (generates(dayElement, element)) return '식상'
  if (controls(dayElement, element)) return '재성'
  if (controls(element, dayElement)) return '관성'
  return '인성'
}
/** 십성 이름 → 갈래. 일간 자리('일간')는 비겁으로 센다. */
export const GROUP_OF_TEN_GOD: Record<string, TenGodGroup> = {
  일간: '비겁', 비견: '비겁', 겁재: '비겁', 식신: '식상', 상관: '식상', 편재: '재성', 정재: '재성', 편관: '관성', 정관: '관성', 편인: '인성', 정인: '인성',
}

/** 지장간(여기·중기·정기). 중기가 없는 지지는 두 글자다. */
export const HIDDEN_STEMS: Record<Branch, Stem[]> = {
  子: ['壬', '癸'],
  丑: ['癸', '辛', '己'],
  寅: ['戊', '丙', '甲'],
  卯: ['甲', '乙'],
  辰: ['乙', '癸', '戊'],
  巳: ['戊', '庚', '丙'],
  午: ['丙', '己', '丁'],
  未: ['丁', '乙', '己'],
  申: ['戊', '壬', '庚'],
  酉: ['庚', '辛'],
  戌: ['辛', '丁', '戊'],
  亥: ['戊', '甲', '壬'],
}

export const STAGES = ['장생', '목욕', '관대', '건록', '제왕', '쇠', '병', '사', '묘', '절', '태', '양'] as const
export type Stage = (typeof STAGES)[number]
/** 12운성의 장생 자리. 戊는 丙을, 己는 丁을 따른다(화토동법). */
const LONG_LIFE: Record<Stem, Branch> = { 甲: '亥', 乙: '午', 丙: '寅', 丁: '酉', 戊: '寅', 己: '酉', 庚: '巳', 辛: '子', 壬: '申', 癸: '卯' }
/** 천간 stem이 지지 branch에서 맞는 12운성. 양간은 순행, 음간은 역행. */
export function stageOf(stem: Stem, branch: Branch): Stage {
  const start = BRANCHES.indexOf(LONG_LIFE[stem])
  const at = BRANCHES.indexOf(branch)
  const step = isYangStem(stem) ? at - start : start - at
  return STAGES[((step % 12) + 12) % 12]
}
export const STRONG_STAGES: ReadonlySet<Stage> = new Set(['장생', '관대', '건록', '제왕'])
export const WEAK_STAGES: ReadonlySet<Stage> = new Set(['병', '사', '묘', '절'])

export const SINSAL12 = ['겁살', '재살', '천살', '지살', '연살', '월살', '망신살', '장성살', '반안살', '역마살', '육해살', '화개살'] as const
export type Sinsal12 = (typeof SINSAL12)[number]
/** 삼합 무리마다 겁살이 서는 자리. */
const ROBBERY_START: Record<Branch, Branch> = {
  申: '巳', 子: '巳', 辰: '巳',
  寅: '亥', 午: '亥', 戌: '亥',
  巳: '寅', 酉: '寅', 丑: '寅',
  亥: '申', 卯: '申', 未: '申',
}
/** 기준 지지(서비스는 연지)의 삼합으로 본 branch의 12신살. */
export function sinsal12Of(base: Branch, branch: Branch): Sinsal12 {
  const start = BRANCHES.indexOf(ROBBERY_START[base])
  return SINSAL12[(BRANCHES.indexOf(branch) - start + 12) % 12]
}

/** 일간의 오행 색 + 일지의 띠. 戊午 → 노란 말. */
export const ELEMENT_COLOR_WORD: Record<FiveElement, string> = { 목: '푸른', 화: '붉은', 토: '노란', 금: '하얀', 수: '검은' }
export const BRANCH_ANIMAL: Record<Branch, string> = {
  子: '쥐', 丑: '소', 寅: '호랑이', 卯: '토끼', 辰: '용', 巳: '뱀', 午: '말', 未: '양', 申: '원숭이', 酉: '닭', 戌: '개', 亥: '돼지',
}

/* ── 관계 ─────────────────────────────────────────── */

const pairKey = (a: string, b: string) => [a, b].sort().join('')
const pairs = (list: string[]) => new Set(list.map((item) => pairKey(item[0], item[1])))

export const STEM_COMBINE: Record<string, FiveElement> = {
  [pairKey('甲', '己')]: '토', [pairKey('乙', '庚')]: '금', [pairKey('丙', '辛')]: '수', [pairKey('丁', '壬')]: '목', [pairKey('戊', '癸')]: '화',
}
export const STEM_CLASH = pairs(['甲庚', '乙辛', '丙壬', '丁癸'])
export const SIX_COMBINE = pairs(['子丑', '寅亥', '卯戌', '辰酉', '巳申', '午未'])
export const CLASH = pairs(['子午', '丑未', '寅申', '卯酉', '辰戌', '巳亥'])
export const BREAK = pairs(['子酉', '丑辰', '寅亥', '卯午', '巳申', '未戌'])
export const HARM = pairs(['子未', '丑午', '寅巳', '卯辰', '申亥', '酉戌'])
export const RESENT = pairs(['子未', '丑午', '寅酉', '卯申', '辰亥', '巳戌'])
/** 형. 寅巳申, 丑戌未의 두 글자씩, 子卯, 그리고 자형(辰辰 午午 酉酉 亥亥). */
export const PUNISH = pairs(['寅巳', '巳申', '寅申', '丑戌', '戌未', '丑未', '子卯', '辰辰', '午午', '酉酉', '亥亥'])
export const TRINES: Array<{ members: [Branch, Branch, Branch]; element: FiveElement }> = [
  { members: ['申', '子', '辰'], element: '수' },
  { members: ['寅', '午', '戌'], element: '화' },
  { members: ['巳', '酉', '丑'], element: '금' },
  { members: ['亥', '卯', '未'], element: '목' },
]
/** 왕지. 반합은 왕지가 든 두 글자다. */
export const PEAK: ReadonlySet<Branch> = new Set(['子', '午', '卯', '酉'])
export const DIRECTIONS: Array<{ members: [Branch, Branch, Branch]; element: FiveElement; name: string }> = [
  { members: ['寅', '卯', '辰'], element: '목', name: '동방' },
  { members: ['巳', '午', '未'], element: '화', name: '남방' },
  { members: ['申', '酉', '戌'], element: '금', name: '서방' },
  { members: ['亥', '子', '丑'], element: '수', name: '북방' },
]
export const keyOf = pairKey

/* ── 신살·길성(일간이나 기둥 기준) ─────────────────── */

export const NOBLE: Record<Stem, Branch[]> = {
  甲: ['丑', '未'], 戊: ['丑', '未'], 庚: ['丑', '未'], 乙: ['子', '申'], 己: ['子', '申'],
  丙: ['亥', '酉'], 丁: ['亥', '酉'], 辛: ['寅', '午'], 壬: ['巳', '卯'], 癸: ['巳', '卯'],
}
export const TAIJI: Record<Stem, Branch[]> = {
  甲: ['子', '午'], 乙: ['子', '午'], 丙: ['卯', '酉'], 丁: ['卯', '酉'], 戊: ['辰', '戌', '丑', '未'],
  己: ['辰', '戌', '丑', '未'], 庚: ['寅', '亥'], 辛: ['寅', '亥'], 壬: ['巳', '申'], 癸: ['巳', '申'],
}
export const LITERARY: Record<Stem, Branch> = { 甲: '巳', 乙: '午', 丙: '申', 丁: '酉', 戊: '申', 己: '酉', 庚: '亥', 辛: '子', 壬: '寅', 癸: '卯' }
export const MUSIC: Record<Stem, Branch> = { 甲: '亥', 乙: '子', 丙: '寅', 丁: '卯', 戊: '寅', 己: '卯', 庚: '巳', 辛: '午', 壬: '申', 癸: '酉' }
/** 학당귀인은 일간의 장생지다. */
export const ACADEMY: Record<Stem, Branch> = LONG_LIFE
export const GOLDEN_CARRIAGE: Record<Stem, Branch> = { 甲: '辰', 乙: '巳', 丙: '未', 丁: '申', 戊: '未', 己: '申', 庚: '戌', 辛: '亥', 壬: '丑', 癸: '寅' }
export const PROSPERITY: Record<Stem, Branch> = { 甲: '寅', 乙: '卯', 丙: '巳', 丁: '午', 戊: '巳', 己: '午', 庚: '申', 辛: '酉', 壬: '亥', 癸: '子' }
/** 양인. 양간 일간만 본다. */
export const BLADE: Partial<Record<Stem, Branch>> = { 甲: '卯', 丙: '午', 戊: '午', 庚: '酉', 壬: '子' }
export const RED_FLAME: Record<Stem, Branch> = { 甲: '午', 乙: '午', 丙: '寅', 丁: '未', 戊: '辰', 己: '辰', 庚: '戌', 辛: '酉', 壬: '子', 癸: '申' }
export const NEEDLE_STEMS: ReadonlySet<Stem> = new Set(['甲', '辛'])
export const NEEDLE_BRANCHES: ReadonlySet<Branch> = new Set(['卯', '午', '申'])
export const KUIGANG: ReadonlySet<string> = new Set(['庚辰', '庚戌', '壬辰', '壬戌', '戊戌'])
export const WHITE_TIGER: ReadonlySet<string> = new Set(['甲辰', '乙未', '丙戌', '丁丑', '戊辰', '壬戌', '癸丑'])
/** 탕화. 일지가 열쇠이고, 다른 자리에 이 글자가 있으면 선다. */
export const SCALD: Partial<Record<Branch, Branch[]>> = { 寅: ['寅', '巳', '申'], 午: ['辰', '午', '丑'], 丑: ['午', '戌', '未'] }

/** 하루를 셋으로 나눈 시진. 오전 卯辰巳, 오후 午未申, 밤 酉戌亥. */
export const SLOT_BRANCHES: Record<'morning' | 'afternoon' | 'night', Branch[]> = {
  morning: ['卯', '辰', '巳'],
  afternoon: ['午', '未', '申'],
  night: ['酉', '戌', '亥'],
}

/** 오서둔. 일간에서 그 시진의 시주 천간. */
export function hourStemOf(dayStem: Stem, branch: Branch): Stem {
  return STEMS[((STEMS.indexOf(dayStem) % 5) * 2 + BRANCHES.indexOf(branch)) % 10]
}

/** 십성 이름. 일간 dayStem에서 본 stem. */
export function tenGodOf(dayStem: Stem, stem: Stem): string {
  const group = groupOf(STEM_ELEMENT[dayStem], STEM_ELEMENT[stem])
  const same = isYangStem(dayStem) === isYangStem(stem)
  const names: Record<TenGodGroup, [string, string]> = {
    비겁: ['비견', '겁재'], 식상: ['식신', '상관'], 재성: ['편재', '정재'], 관성: ['편관', '정관'], 인성: ['편인', '정인'],
  }
  return names[group][same ? 0 : 1]
}
/** 지지 본기의 천간. 지지의 십성은 이 글자로 센다. */
export const BRANCH_MAIN_STEM: Record<Branch, Stem> = Object.fromEntries(
  BRANCHES.map((branch) => [branch, HIDDEN_STEMS[branch][HIDDEN_STEMS[branch].length - 1]]),
) as Record<Branch, Stem>
