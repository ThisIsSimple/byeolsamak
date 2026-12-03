import type { ManseView, TodayScoreView } from '@byeolsamak/contracts'
import type { Manse, TodayScore } from '@byeolsamak/saju-engine'

/**
 * 만세력과 오늘의 운세 점수에서 응답에 싣는 칸. 프로덕션 앱(app.ts)과 스테이징 샌드박스가 같이 쓴다.
 * 이 파일은 모델 코드를 import하지 않는다(샌드박스 번들에 들어간다).
 */
/** 만세력에서 응답에 싣는 칸. caveats·uncertain은 charts에 있으므로 뺀다. */
export function manseView(manse: Manse): ManseView {
  const { caveats: _caveats, uncertain: _uncertain, ...rest } = manse
  return rest
}

/** 오늘의 운세 점수에서 응답에 싣는 칸. 날짜(on)와 일진은 응답의 on·today에 있다. 행운의 오행은 lucky에 있다. */
export function fortuneView(fortune: TodayScore): TodayScoreView {
  const { on: _on, pillar: _pillar, luckyElement: _lucky, ...rest } = fortune
  return rest
}

/** 서버 시계의 한국 날짜(YYYY-MM-DD). */
export function koreanToday(now = Date.now()): string {
  return new Date(now + 9 * 3600_000).toISOString().slice(0, 10)
}

