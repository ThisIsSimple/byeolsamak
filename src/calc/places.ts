/**
 * City longitudes used only when the client sends a name and no longitude.
 * Values match the saju-verify persona places (city reference points, not a geocoder).
 * Unknown names fall back to Seoul and the chart records that assumption.
 */
export const PLACES: Record<string, number> = {
  서울: 126.978,
  부산: 129.075,
  대구: 128.601,
  광주: 126.852,
  인천: 126.705,
  제주: 126.531,
  강릉: 128.876,
}

export const SEOUL_LONGITUDE = PLACES.서울

export type LongitudeSource = 'given' | 'catalog' | 'default-seoul'

export function resolveLongitude(place: { name: string; longitude?: number }): {
  longitude: number
  source: LongitudeSource
} {
  if (typeof place.longitude === 'number' && Number.isFinite(place.longitude)) {
    return { longitude: place.longitude, source: 'given' }
  }
  const fromCatalog = PLACES[place.name.trim()]
  if (fromCatalog !== undefined) return { longitude: fromCatalog, source: 'catalog' }
  return { longitude: SEOUL_LONGITUDE, source: 'default-seoul' }
}
