/**
 * 출생지 이름 → 경도. 요청에 경도가 없고 이름만 있을 때만 쓴다. 지오코더가 아니라 시군구 단위의 기준점이다.
 * 표는 places-data.ts(시군구 250곳)에서 만들고, 아래 이름들을 받는다(띄어쓰기는 보지 않는다):
 * - 시도: 서울, 서울특별시, 서울시, 경기, 경기도, 경북, 경상북도 …
 * - 시군구: 강릉, 강릉시, 강원 강릉시, 울산 북구, 울산광역시 북구, 수원시 팔달구, 경기 수원 팔달구, 수원(구가 있는 시는 구들의 평균) …
 *   두 곳 이상에 같은 이름이 있으면(북구, 중구, 고성군) 시도를 붙여야 찾는다.
 * - 예전 이름과 섬: 마산, 진해, 이리, 삼천포, 온양, 충무, 장승포, 송탄, 미금, 대천, 점촌, 영일, 여천, 동광양, 청원, 승주, 전라북도, 강원도, 울릉도, 강화도 …
 * - 광주시는 받지 않는다(광주광역시와 경기 광주시가 갈린다). 광주, 경기 광주시처럼 적어야 한다.
 * 처음부터 있던 일곱 곳(서울, 부산, 대구, 광주, 인천, 제주, 강릉)의 값은 saju-verify 페르소나 기준점 그대로 둔다.
 * 모르는 이름은 서울 경도로 보고 차트에 그 전제를 적는다.
 */
import { REGIONS } from './places-data.js'

/** saju-verify 페르소나의 기준점. 이 이름들(과 그 시도의 다른 이름)은 이 값을 쓴다. */
const PINNED: Record<string, number> = {
  서울: 126.978,
  부산: 129.075,
  대구: 128.601,
  광주: 126.852,
  인천: 126.705,
  제주: 126.531,
  강릉: 128.876,
}

/** 시도의 정식 이름 → 받는 다른 이름. 첫째가 화면에 쓰는 짧은 이름이다. */
const SIDO_NAMES: Record<string, string[]> = {
  서울특별시: ['서울', '서울시'],
  부산광역시: ['부산', '부산시'],
  대구광역시: ['대구', '대구시'],
  인천광역시: ['인천', '인천시'],
  광주광역시: ['광주'],
  대전광역시: ['대전', '대전시'],
  울산광역시: ['울산', '울산시'],
  세종특별자치시: ['세종'],
  경기도: ['경기'],
  강원특별자치도: ['강원', '강원도'],
  충청북도: ['충북'],
  충청남도: ['충남'],
  전라북도: ['전북', '전북특별자치도'],
  전라남도: ['전남'],
  경상북도: ['경북'],
  경상남도: ['경남'],
  제주특별자치도: ['제주', '제주도'],
}

/** 예전 이름과 섬 이름 → 지금의 이름(이 파일이 받는 이름이면 된다). */
const ALIASES: Record<string, string> = {
  울릉도: '울릉군',
  강화도: '인천강화군',
  거제도: '거제시',
  안면도: '태안군',
  백령도: '옹진군',
  제주섬: '제주',
  마산: '창원시마산합포구',
  마산시: '창원시마산합포구',
  진해: '창원시진해구',
  진해시: '창원시진해구',
  이리: '익산시',
  이리시: '익산시',
  삼천포: '사천시',
  삼천포시: '사천시',
  온양: '아산시',
  온양시: '아산시',
  충무: '통영시',
  충무시: '통영시',
  장승포: '거제시',
  송탄: '평택시',
  미금: '남양주시',
  대천: '보령시',
  점촌: '문경시',
  영일: '포항시',
  영일군: '포항시',
  여천: '여수시',
  여천시: '여수시',
  동광양: '광양시',
  청원: '청주시청원구',
  청원군: '청주시청원구',
  승주: '순천시',
  승주군: '순천시',
  금릉: '김천시',
  중원: '충주시',
  제원: '제천시',
  천원: '천안시',
  경북군위: '대구군위군',
  경상북도군위군: '대구군위군',
}

/** 시도를 붙이지 않으면 어느 곳인지 갈리는 이름. */
const AMBIGUOUS = ['광주시']

const normalize = (name: string) => name.replace(/\s+/g, '')

interface Place {
  /** 화면에 보이는 이름(예: '경북 포항시 북구'). */
  label: string
  longitude: number
  /** 이 곳을 가리키는 이름들(띄어쓰기 없이). */
  keys: string[]
}

const round = (value: number) => Math.round(value * 1000) / 1000
const mean = (values: number[]) => round(values.reduce((sum, value) => sum + value, 0) / values.length)
/** '포항시' → '포항', '가평군' → '가평'. 한 글자가 되면 줄이지 않는다. */
const short = (name: string) => (/^.{2,}[시군]$/.test(name) ? name.slice(0, -1) : null)

function buildPlaces(): Place[] {
  const places: Place[] = []
  const bySido = new Map<string, number[]>()
  const parents = new Map<string, { sido: string; city: string; values: number[] }>()

  for (const [sido, sigungu, longitude] of REGIONS) {
    bySido.set(sido, [...(bySido.get(sido) ?? []), longitude])
    const split = /^(.+시)(.+구)$/.exec(sigungu)
    const local = split ? [sigungu, `${short(split[1]) ?? split[1]}${split[2]}`, split[2]] : [sigungu, ...(short(sigungu) ? [short(sigungu)!] : [])]
    if (split) {
      const key = `${sido}|${split[1]}`
      const parent = parents.get(key) ?? { sido, city: split[1], values: [] }
      parent.values.push(longitude)
      parents.set(key, parent)
    }
    const sidoShort = SIDO_NAMES[sido]?.[0] ?? sido
    places.push({ label: `${sidoShort} ${split ? `${split[1]} ${split[2]}` : sigungu}`, longitude, keys: withSido(sido, local) })
  }
  for (const { sido, city, values } of parents.values()) {
    const local = [city, ...(short(city) ? [short(city)!] : [])]
    places.push({ label: `${SIDO_NAMES[sido]?.[0] ?? sido} ${city}`, longitude: mean(values), keys: withSido(sido, local) })
  }
  for (const [sido, values] of bySido) {
    const names = [sido, ...(SIDO_NAMES[sido] ?? [])]
    const pinned = names.map((name) => PINNED[name]).find((value) => value !== undefined)
    places.push({ label: SIDO_NAMES[sido]?.[0] ?? sido, longitude: pinned ?? mean(values), keys: names })
  }
  return places
}

/** 시도 이름을 붙인 꼴과 붙이지 않은 꼴(맨 이름은 나중에 겹치는지 본다). */
function withSido(sido: string, local: string[]): string[] {
  const sidoNames = [sido, ...(SIDO_NAMES[sido] ?? [])]
  return [...local, ...sidoNames.flatMap((name) => local.map((item) => `${name}${item}`))]
}

function buildIndex(places: Place[]): Map<string, number> {
  const sidoKeys = new Set(Object.entries(SIDO_NAMES).flatMap(([sido, names]) => [sido, ...names]))
  const owners = new Map<string, Set<number>>()
  places.forEach((place, index) => {
    for (const key of place.keys) owners.set(key, (owners.get(key) ?? new Set()).add(index))
  })
  const index = new Map<string, number>()
  for (const [key, who] of owners) {
    const list = [...who]
    // 시도 이름은 시도가 갖는다(광주 → 광주광역시, 제주 → 제주도). 여러 곳에 걸친 맨 이름(북구, 고성)은 받지 않는다.
    const sidoOwner = list.find((i) => sidoKeys.has(places[i].keys[0]) && places[i].keys.includes(key))
    if (sidoKeys.has(key) && sidoOwner !== undefined) index.set(key, places[sidoOwner].longitude)
    else if (list.length === 1) index.set(key, places[list[0]].longitude)
  }
  for (const [name, longitude] of Object.entries(PINNED)) index.set(name, longitude)
  // 광역시와 같은 이름의 시: 광주시는 광주광역시로도, 경기 광주시로도 읽힌다. 시도를 붙여야 찾는다.
  for (const name of AMBIGUOUS) index.delete(name)
  for (const [former, current] of Object.entries(ALIASES)) {
    const longitude = index.get(current)
    if (longitude !== undefined) index.set(former, longitude)
  }
  return index
}

const PLACE_LIST = buildPlaces()
const INDEX = buildIndex(PLACE_LIST)

/** 받는 이름(띄어쓰기 없는 꼴) → 경도. */
export const PLACES: Readonly<Record<string, number>> = Object.freeze(Object.fromEntries(INDEX))

/** 화면의 자동 완성에 쓰는 이름. 시도 열일곱, 구가 있는 시, 시군구. 모두 resolveLongitude가 찾는다. */
export const PLACE_NAMES: readonly string[] = [
  ...PLACE_LIST.filter((place) => !place.label.includes(' ')).map((place) => place.label),
  ...PLACE_LIST.filter((place) => place.label.includes(' '))
    .map((place) => place.label)
    .sort((a, b) => a.localeCompare(b, 'ko')),
]

export const SEOUL_LONGITUDE = PINNED.서울

export type LongitudeSource = 'given' | 'catalog' | 'default-seoul'

export function resolveLongitude(place: { name: string; longitude?: number }): {
  longitude: number
  source: LongitudeSource
} {
  if (typeof place.longitude === 'number' && Number.isFinite(place.longitude)) {
    return { longitude: place.longitude, source: 'given' }
  }
  const fromCatalog = INDEX.get(normalize(place.name))
  if (fromCatalog !== undefined) return { longitude: fromCatalog, source: 'catalog' }
  return { longitude: SEOUL_LONGITUDE, source: 'default-seoul' }
}
