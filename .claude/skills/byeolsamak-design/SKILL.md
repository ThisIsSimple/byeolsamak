---
name: byeolsamak-design
description: 별사막(saju.yeodam.ai) 웹 화면을 만들거나 고칠 때 쓴다. v2 "귀여운 밤사막" — 사주아이식 귀여운 카드 UI를 짙은 남색 별사막 밤 위에 올린 디자인 시스템. apps/web/ 아래 HTML·CSS·TS, 랜딩·입력·기다림·미리보기·결제 시트·전체 결과·공유 카드·궁합 화면, 색·글꼴·여울이 포즈 SVG·모션, 그리고 390/1280 스크린샷 검증법을 담는다.
---

# 별사막 디자인 시스템 v2 — 귀여운 밤사막

기준: `docs/design/DESIGN_BRIEF.md`(왜·무엇을), `docs/design/refs/sajukid-landing.png`(구성 참고), `docs/design/REFS.md`. 이 스킬은 **어떻게**와 **검사 목록**이다. 충돌하면 브리프가 이긴다.

한 문장: **사주아이처럼 귀여운 카드 구성 + 여울이가 주인공, 배경은 거의 검정에 가까운 짙은 남색 별사막 밤(별, 별자리 선, 모래 언덕, 오아시스 빛), 포인트는 모래·별금.**

## 경계

- 바꾸는 곳: `apps/web/**`, 필요하면 `apps/web/vite.config.ts` input. 폼 기본값을 위해 `apps/web/src/api.ts`의 `readPerson()` 수정 허용.
- 바꾸지 않는 곳: `apps/api/**`, `packages/**`, `fixtures/`, 테스트의 기대값, `docs/reading-schema.md` 계약, `.env*`, 두 앱의 `wrangler.jsonc`.
- 결제·로그인은 UI 상태만. 토스/Supabase 호출, 배포, push 금지.
- 프레임워크 추가 금지(Vite + TS + 순수 DOM). 런타임 의존성 추가 금지. 글꼴은 아래 CDN만.
- 입력칸 `name` 유지(nickname, gender, calendar, leap, date, time, unknown, place, longitude, 궁합 두 번째 사람은 `b_` 접두사).
- `data-testid`: `birth-form`, `nickname`, `birth-date`, `birth-time`, `cta-preview`, `result`, `cta-unlock`, `pay-sheet`, `share`, `theme-card`.

## 글꼴

```html
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jua&display=swap">
```
Jua: 로고, 카드 제목, 결과 요약, 말풍선 강조. 나머지 Pretendard. 입력 글자 16px 이상.

## 토큰

이 폴더의 `tokens.css`를 `apps/web/src/tokens.css`로 복사해 `styles.css` 첫 줄에서 import. hex를 직접 쓰지 말고 토큰을 쓴다. 주제 카드 색은 `--card-*`/`--art-*`.

## 구성 요소 (사주아이 구조를 별사막 말로)

1. **밤사막 배경** `SkyBackdrop`: `--bg-sky` + 작은 점 별(CSS radial 또는 인라인 SVG) + 반짝 별 ≤6 + 별자리 선 SVG + 언덕 실루엣 2겹(SVG path, `--c-dune-1/2`) + `--bg-oasis-glow` + 초승달. 이미지 파일 없이.
2. **헤더**: 로고 "별사막"(Jua, sand) + 오른쪽 대추야자 잔액 칩 또는 작은 "로그인" 글자 버튼(입력을 막지 않음).
3. **히어로**: 언덕 위 여울이 `sit` 160–200px + 둥근 말풍선 + 가격 배지 "미리보기 무료 · 전체 대추야자 1알 990원".
4. **빠른 입력 카드**(티켓 모양, sand-2 배경, 모서리 반원 펀치): 주제 칩 가로 스크롤 → 세그먼트(성별, 양/음력) → 생년월일 8자리 → 시간 4자리 + 모름 → "자세히"(이름, 출생지=서울, 경도, 윤달) → CTA.
5. **무료권 티켓 배너**: "로그인하면 첫 풀이 무료 · 대추야자 1알"(점선 절취선, 오른쪽 대추야자 그림).
6. **상품 카드 그리드** `ThemeCard`(2열, 간격 12px): 파스텔 카드 + 오려 낸 그림 영역(주제별 모양, `--art-*` 배경, 여울이 포즈) + Jua 제목 + 대추야자 배지(오른쪽) + 부제 한 줄. 신년운세는 2칸 폭 큰 카드 + NEW. 이브 연애는 "이브 한정" 배지. 마지막에 Coming soon 점선 카드.
7. **대추야자 배지** `DateBadge`: 알약, sand-2 배경, 밤색 대추야자 SVG + 숫자, `aria-label="대추야자 N알"`.
8. **하단 고정 CTA** `StickyCTA`: gold 배경, night 글자, Jua 18px, 높이 56px, 모서리 pill, `--shadow-toy`, 누르면 3px 눌림. safe-area 패딩. 컬럼 폭(`--col-max`) 안에.
9. **기다림** `YeoulLoader`: 여울이 `connect` + 별 8개 순차 점등과 선 잇기 + 단계 문구 + "보통 20초쯤".
10. **결과**: 말풍선 intro → `SummaryHero`(Jua 24–30px) → `ScoreCard`(동글 게이지, 별 아이콘) → 섹션 카드 → `LockedCard`(흐림 + 자물쇠 + "잠김" + 대추야자 1) → 고정 CTA "대추야자 1알(990원)로 전체 보기".
11. **결제 시트** `PaySheet`: 아래에서 스프링, 모서리 32px, 여울이 `date`, 잔액, 1알=990원, 첫 풀이 무료 안내, 로그인 버튼 자리 4개, 비활성 결제 버튼 "곧 열려요", 닫기, 배경 스크롤 잠금, ESC 닫기.
12. **전체 결과**: 섹션 카드 + `MonthStrip`(12달 가로 스크롤 카드, 점수=별 1–5개 + 키워드) + `LuckyTiles`(2×2) + factLine 작게 + `ShareCard` 저장 + "다른 별도 볼까요?" ThemeCard 3개.
13. **FAQ 아코디언**, **푸터**(여담 시리즈, 사업자 정보 자리, 언덕 실루엣 위).

## 여울이 포즈 SVG

`apps/web/public/yeoul/{sit,listen,connect,wave,date,heart,star,moon,sleep}.svg`. 기존 `apps/web/public/mascot.svg`의 얼굴 비율과 색을 기준으로 몸통·꼬리·앞발을 더한 단순 평면 벡터(그라데이션 최소, 외곽선 없이 면으로). 털 `#E8D5AE`, 배·주둥이 `#F6EBD3`, 귀 안·꼬리 끝 `#7B3F24`, 눈 `#1F2340` + 금 하이라이트, 소품은 gold/date/ember. **노란 털·초록 옷 금지.** 파일당 4KB 안팎. 모든 포즈는 같은 얼굴이어야 한다 — 먼저 `sit` 하나를 만들어 스크린샷으로 확인한 뒤 복제·변형한다.

## Do

- 첫 화면(390×844)에 여울이 + 말풍선 + 가격 배지 + 입력 필수 칸 + CTA.
- 카드마다 다른 색·모양·포즈로 "골라 보는 재미".
- 문구는 짧고 장난스럽게, 해요체: "올해 내 별은 몇 개?", "이브에 누가 올까요?", "타고난 별자리 지도", "돈 바람은 언제 불까", "두 여우 꼬리 맞대기".
- 입력 전 로그인 없음. 마지막 입력 재사용.
- 탭하면 장난감처럼 눌리는 피드백.
- 1280에서는 가운데 `--col-max` 컬럼 + 양옆 넓은 밤사막(언덕이 화면 끝까지).

## Don't

- 사주아이 그림·문구·고양이 코인·체크무늬·핑크/노랑 테마 복제.
- 하단 알약 탭바(카드·CTA를 가림).
- 실사 사진, 외부 이미지, 이모지 아이콘.
- 근거 없는 숫자·가짜 후기.
- 본문 풀이를 말풍선에. 말풍선은 intro/outro/히어로/빈 상태만.
- ember·oasis를 글자색으로. 파스텔 카드 위 글자는 `--c-text-on-card`.
- 무한 반짝임(별 제외), 화면당 반짝 별 7개 이상.

## 화면 검사 목록

| 화면 | 390×844 | 1280×800 |
| --- | --- | --- |
| 랜딩 `/` | 여울이·말풍선·가격 배지·입력 필수 칸·CTA가 첫 화면. 아래로 무료권 → 2열 카드 → FAQ | 가운데 컬럼, 양옆 밤사막 |
| 카드 그리드 | 6+1 카드, 주제별 색·모양·포즈·배지 | 2열 유지(또는 3열) |
| 입력 `/read.html?theme=` | 주제 카드 머리 + 입력 카드 + 고정 CTA | 동일 |
| 기다림 | 여울이 connect + 별 잇기 | 동일 |
| 미리보기 | 요약, 점수, 잠긴 카드, 고정 해금 CTA | 동일 |
| 결제 시트 | 아래에서, 닫기, 스크롤 잠금 | 가운데 모달 |
| 전체 결과 `?demo=full`(dev만) | 12달 가로 스크롤, 행운 타일 | 동일 |
| 궁합 | 나/상대 탭 1화면 | 두 칸 나란히 가능 |

## 검증

```bash
npx playwright install chromium        # 처음 한 번 (playwright는 devDependency)
LLM_PROVIDER=mock npm run dev &        # API :3000 + Vite :5173 (/v1, /api → :3000). 저장소 루트에서
node .claude/skills/byeolsamak-design/scripts/screenshot.mjs http://localhost:5173 step-N-name
```

- `design-shots/<label>/`의 `m390-*`, `d1280-*`, `*-flow-1..4`, `report.json`.
- `report.json`: m390 landing·read-*의 `ctaVisibleAboveFold` = true, flow `resultShown` = true, `errors` = [].
- **이미지를 직접 열어** 검사 목록과 대조한다. 기준선(전)은 `docs/design/baseline/`.
- 마치기 전 `npm test`, `npm run typecheck`, `npm run build`.
- `design-shots/`는 `.gitignore`.

## 상단 중앙 여울이 (피클 AI '꼬득이' 방식)

브리프 12장이 정본. 요약:
- 모든 페이지 헤더 중앙, 헤더 아래 경계에 반쯤 걸침. 88px → 스크롤 시 56px. 로고 왼쪽, 칩 오른쪽.
- 인라인 SVG(그룹 `#ears #eyes #tail #body #props`) + CSS + `apps/web/src/yeoul.ts` 상태 머신. 상태: `idle | poke | listen | nod | thinking | happy | sad | date`. `data-mood`로 CSS 전환. 이벤트 `yeoul:mood`.
- idle: 무작위 깜빡임, 숨쉬기, 꼬리 살랑. 탭: 튀기 + 말풍선. 입력 포커스: listen. 제출: thinking. 결과: happy. 오류: sad. 결제 시트: date.
- 버튼 역할 + `aria-live` 말풍선. `prefers-reduced-motion`에서 루프 끔.
- 라이브러리 금지, JS 2KB gzip 이하.
- 검사: 390/1280 모든 화면에서 상단 중앙에 보이고, 카드·CTA를 가리지 않는다. 스크린샷 스크립트가 탭 → 말풍선(`*-yeoul-poke.png`), 스크롤 뒤 56px(`*-yeoul-scrolled.png`), 제출 직후(`*-yeoul-thinking.png`), 결과 직후(`*-yeoul-happy.png`)를 찍고, `report.json`의 `page: "yeoul"` 줄에 단계별 `data-mood`를 적는다.

구현된 모양(`apps/web/src/yeoul.ts`, `styles.css`의 "상단 중앙 여울이"):
- `mountChrome()`이 `.site-header` 안에 `.yeoul`을 꽂는다. HTML은 고치지 않는다. 헤더는 `position: sticky`, 높이 `--header-h`(64px, 데스크톱 72px). 스크롤하면 `.is-scrolled`가 붙어 밤색 띠가 깔리고 버튼이 `scale: .636`(88→56)로 줄어든다.
- `main`은 여울이 아래 절반만큼 `padding-top: 46px`를 둔다. 말풍선(`.yeoul__say`)은 여울이 **오른쪽**, 이 띠 안에 뜬다. 아래로 띄우면 랜딩 히어로 말풍선과 겹친다.
- 다른 모듈은 `import { mood } from './yeoul.js'` 뒤 `mood('thinking')`처럼 부른다. 안에서 `yeoul:mood` 이벤트를 쏜다. `detail`은 `{ mood, say? }`이고 `say: ''`이면 말하지 않는다.
- `poke`, `nod`, `happy`, `sad`는 잠깐 하고 머물던 상태(`idle`, `listen`, `thinking`, `date`)로 돌아온다. 입력 포커스·생년월일 8자리·탭은 `yeoul.ts`가 직접 듣고, 제출·결과·오류는 `flow.ts`, 결제 시트는 `sheet.ts`가 알린다.
- 포즈는 `data-mood`별 `transform`으로 잡고 그 위에 애니메이션을 얹는다. `prefers-reduced-motion`에서는 tokens.css가 애니메이션을 끄므로 포즈만 바뀌고, 깜빡임 타이머도 돌지 않는다.
- 얼굴 좌표는 `tools/make-yeoul.mjs`의 `head()`와 같다. 얼굴을 고치면 둘을 같이 고친다. 별자리 선과 초승달은 가운데 자리를 비켜 오른쪽으로 옮겼다.
