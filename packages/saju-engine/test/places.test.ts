import { describe, expect, it } from 'vitest'
import { PLACES, PLACE_NAMES, resolveLongitude } from '../src/places.js'
import { REGIONS } from '../src/places-data.js'

const at = (name: string) => resolveLongitude({ name })

describe('birthplace catalog', () => {
  it('keeps the seven saju-verify reference points', () => {
    expect(at('서울').longitude).toBe(126.978)
    expect(at('부산').longitude).toBe(129.075)
    expect(at('대구').longitude).toBe(128.601)
    expect(at('광주').longitude).toBe(126.852)
    expect(at('인천').longitude).toBe(126.705)
    expect(at('제주').longitude).toBe(126.531)
    expect(at('강릉').longitude).toBe(128.876)
    expect(at('서울특별시').longitude).toBe(126.978)
  })

  it('covers every 시군구 and every name the screen suggests', () => {
    expect(REGIONS).toHaveLength(250)
    for (const [, , longitude] of REGIONS) {
      expect(longitude).toBeGreaterThan(124.5)
      expect(longitude).toBeLessThan(131)
    }
    expect(PLACE_NAMES.length).toBeGreaterThanOrEqual(250)
    for (const name of PLACE_NAMES) expect(at(name).source, name).toBe('catalog')
  })

  it('reads the usual spellings, ignoring spaces', () => {
    for (const [a, b] of [
      ['울산 북구', '울산광역시 북구'],
      ['울산북구', '울산 북구'],
      ['포항', '포항시'],
      ['경기 수원 팔달구', '수원시 팔달구'],
      ['강원도 원주', '강원특별자치도 원주시'],
      ['전북특별자치도 전주시', '전라북도 전주시'],
      ['마산', '경남 창원시 마산합포구'],
      ['울릉도', '경북 울릉군'],
      ['경북 군위', '대구 군위군'],
    ]) {
      expect(at(a).source, a).toBe('catalog')
      expect(at(a).longitude, a).toBe(at(b).longitude)
    }
    // 울산 북구는 울산 시청 쪽보다 동쪽이다.
    expect(at('울산 북구').longitude).toBeGreaterThan(at('울산').longitude)
  })

  it('does not guess between places with the same name', () => {
    for (const name of ['북구', '중구', '고성', '고성군', '광주시']) expect(at(name).source, name).toBe('default-seoul')
    expect(at('강원 고성군').longitude).not.toBe(at('경남 고성군').longitude)
    expect(at('경기 광주시').longitude).not.toBe(at('광주').longitude)
    expect(Object.keys(PLACES)).not.toContain('북구')
  })

  it('still prefers a longitude that was sent', () => {
    expect(resolveLongitude({ name: '울산', longitude: 129.361 })).toEqual({ longitude: 129.361, source: 'given' })
  })
})
