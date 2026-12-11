---
name: byeolsamak-design
description: 별사막(byeolsamak.com) 웹 화면을 만들거나 고칠 때 쓴다. v3 "일러스트 밤사막" — 생성 컨셉아트 여울이(WebP)를 에셋으로 쓰고, 거의 검정에 가까운 남색 별사막 밤 위에 크림·파스텔 카드를 올린 디자인 시스템. apps/web/ 아래 HTML·CSS·TS, 랜딩·입력·기다림·미리보기·결제 시트·전체 결과·공유 카드·궁합 화면, 색·글꼴·여울이 에셋·카드 문법·모션, 그리고 390/1280 스크린샷 검증법을 담는다.
---

# 별사막 디자인 시스템 v3 — 일러스트 밤사막

기준: `docs/design/DESIGN_BRIEF.md`(왜·무엇을), **`docs/design/concept/target-mockup-labeled.png`(품질 기준)**, `docs/design/concept/ASSETS.md`(에셋), `docs/design/concept/ANIMATION_CONCEPT.md`(상태 머신). 이 스킬은 **어떻게**와 **검사 목록**이다. 충돌하면 브리프가 이긴다.

한 문장: **생성 아트 여울이가 주인공이고, 거의 검정에 가까운 남색 밤하늘·금색 별자리·짙은 모래 언덕 위에 크림·파스텔 카드를 올린, 다듬어진 한국 상용 앱.** 화면을 고칠 때마다 목업을 열어 나란히 비교한다. 비평 기록은 `docs/design/v3-critique.md`.

## 경계

- 바꾸는 곳: `apps/web/**`, 이 스킬, `docs/design/**`.
- 바꾸지 않는 곳: `apps/api/**`, `packages/**`, `fixtures/`, 테스트의 기대값, `docs/reading-schema.md` 계약, `.env*`, 두 앱의 `wrangler.jsonc`.
- 결제·로그인은 UI 상태만. 토스/Supabase 호출, 배포, push 금지.
- 프레임워크·런타임 의존성·애니메이션 라이브러리(Lottie, Rive 등) 추가 금지. Vite + TS + 순수 DOM.
- 입력칸 `name` 유지(nickname, gender, calendar, leap, date, time, unknown, place, longitude, 궁합 두 번째 사람은 `b_` 접두사).
- `data-testid`: `birth-form`, `nickname`, `gender-female`, `gender-male`, `birth-date`, `birth-time`, `cta-preview`, `result`, `cta-unlock`, `pay-sheet`, `share`, `theme-card`, `yeoul`, `yeoul-say`.

## 여울이 에셋

**여울이는 전부 `apps/web/public/yeoul/*.webp` 생성 아트다. 손으로 SVG 여울이를 그리지 않는다.** 새 포즈가 필요하면 컨셉아트를 새로 뽑아 같은 방식으로 넣는다(ASSETS.md).

| 파일 | 쓰는 곳 |
| --- | --- |
| `face` (1x/2x/3x) | 헤더 상단 중앙. 88×73으로 표시 |
| `hero` (1x/2x/3x) | 랜딩 히어로 전신, 공유 카드 캔버스 |
| `expr-thinking` | 기다림 화면 |
| `expr-result-good` / `expr-result-soso` | 결과 머리(점수 평균 70 이상이면 good). soso는 오류 문장 옆에도 |
| `expr-thanks-dates` | 결제 시트, 무료권 배너, 돈·일 카드 |
| `expr-greeting` | 결과 outro, 궁합 카드 |
| `expr-surprised-poke` / `expr-guide` | 탭했을 때 / 입력칸에 들어왔을 때 전신 그림이 잠깐 바뀌는 표정 |
| `sticker-newyear-star` `-eve-moon` `-natal-dune` `-love-heart` | 상품 카드 그림 |

그림은 늘 `ui.ts`의 `art(name, { height, alt, cls, priority, stage })`로 넣는다. 이 함수가 `srcset`(폭 서술자, 1x/2x/3x 파일), `sizes`, `width`/`height`, `loading="lazy"`를 붙인다. 첫 화면의 헤더 얼굴과 히어로만 `priority: true`(`fetchpriority="high"`). 파일 크기 표는 `ui.ts`의 `ART`에 있고, 에셋을 더하면 거기에 픽셀 크기를 적는다. 장식이면 `alt=""`, 내용이 있으면 한 문장 alt.

`stage: true`를 주면 그 전신 그림은 여울이 상태에 따라 표정이 바뀐다(`data-yeoul-stage`). **전신 표정은 2x 원본이 280px라 140px 이하로만 쓴다.** 히어로(190px)처럼 큰 자리에서는 바뀐 동안 `[data-swapped]`로 150px까지 줄여 보여 준다. 파비콘은 `public/favicon.png`(face로 만든 한 장).

## 글꼴

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Gaegu:wght@700&family=Jua&display=swap">
```

| 글꼴 | 토큰 | 쓰는 곳 |
| --- | --- | --- |
| Pretendard Variable | `--f-body` | 본문, UI, 카드 제목, 섹션 제목, 버튼. 굵기 600·700·800으로 위계 |
| Jua | `--f-display` | 로고 "별사막", 히어로 헤드라인, 결과 한 줄 요약, 기다림 문구. **그 밖에는 쓰지 않는다** |
| Gaegu Bold | `--f-hand` | 여울이 말풍선만 |

이 셋 말고는 쓰지 않는다. 크기는 `--t-12`…`--t-28`, 행간 `--lh-tight`(1.25, 제목) / `--lh-ui`(1.4) / `--lh-body`(1.7, 풀이 본문), 자간 `--ls-tight`(제목) / `--ls-ui`. 입력 글자는 16px 이상. 숫자 칸은 `tabular-nums`.

## 토큰과 간격

이 폴더의 `tokens.css`와 `apps/web/src/tokens.css`는 같은 내용이다(고치면 둘 다). hex를 직접 쓰지 말고 토큰을 쓴다.

- 4/8 그리드. 좌우 여백 `--gutter` 20px, 카드 사이 `--gap-card` 12px, 섹션 사이 `--gap-section` 36px.
- 모서리: 입력 14px, 카드 `--r-lg` 22px, 입력 카드·시트 `--r-xl` 28px.
- 그림자: 카드는 `--shadow-card`(`0 8px 24px rgba(0,0,0,.28)` + 안쪽 1px 하이라이트). **두꺼운 아래 그림자(장난감 그림자), 티켓 펀치, 점선 절취선, 삐뚤한 clip-path는 쓰지 않는다.**
- 누르면 `scale(.975)` 정도로만 눌린다.

## 구성 요소

1. **밤사막 배경** `skyBackdrop()`: `--bg-sky`(거의 검정 → 지평선만 푸르게) + 금색 5각 별·점선 별자리 2개(이름표 양옆 띠에만. 말풍선·헤드라인 뒤로 지나가지 않게) + 반짝 별 5개(좌우 가장자리에만. 1280에서 가운데 컬럼 안에 떨어지지 않게) + 언덕 실루엣 2겹. 페이지 전체에는 옅은 점 별 타일. 이미지 파일 없이 CSS/SVG.
2. **헤더** `mountChrome(line)`: 반투명 둥근 띠(52px) 안에 메뉴 버튼(주제 목록) + 로고 "별사막" + 오른쪽 선물 버튼(첫 풀이 무료권 시트). HTML에는 빈 `<header class="site-header">`만 둔다.
3. **상단 중앙 여울이**: 아래 절.
4. **히어로**(랜딩): 왼쪽 전신 `hero`(190px, 언덕 위) + 오른쪽 Jua 헤드라인 + 가격 알약 둘("미리보기 무료", "전체 🌰1 990원").
5. **빠른 입력 카드** `.card.form-card`: 주제 칩 → 이름(선택) + 성별 → 생년월일 8자리 + 양/음력 → 시간 4자리 + 시간 모름 → "출생지 바꾸기" → CTA. **성별은 기본값이 없고 필수다.** 안 고르면 칸 아래 "성별을 골라 주세요".
6. **상품 카드** `themeCard()`: 2열, 파스텔 면(`--card-*`), 위쪽 대부분이 스티커, 아래 반투명 이름판(제목 15/800 + 부제 12), 오른쪽 위 원형 대추야자 배지, 왼쪽 위 작은 깃발(NEW, 이브 한정). 스티커가 없는 돈·일, 궁합은 CSS 모양판(크림 테두리) + `expr-*` 전신에 크림 외곽선 필터. Coming soon은 2칸 폭 점선 줄.
7. **대추야자 배지** `dateBadge(n)`: 크림 면 + 금 테두리 + 갈색 대추야자 + 숫자. `date-badge--round`는 카드용 36px 원. `aria-label="대추야자 N알"`.
8. **CTA** `.btn--cta`: 금색, 54px, 모서리 16px, Pretendard 17/800. 입력·결과 화면은 `.sticky-cta`로 하단 고정 1개.
9. **기다림** `renderLoader()`: 별 8개가 차례로 켜지며 이어지고 그 아래 `expr-thinking`.
10. **결과** `renderResult()`: 표정 여울이 + intro 말풍선 → 한 줄 요약(Jua, gold) → 점수 게이지(유리 카드) → 기둥·오행 → 크림 섹션 카드 → 잠긴 카드(흐림 + "잠김" + 배지) → outro → factLine → 공유 → 다른 주제 2장 → 고정 CTA.
11. **결제 시트** `openPaySheet()`: 아래에서 스프링, `expr-thanks-dates`, 잔액·가격 표, 첫 풀이 무료, 로그인 자리 4개, 비활성 "곧 열려요". 1280에서는 가운데 모달.
12. **전체 결과**: 12달 가로 스크롤 카드, 행운 타일 2×2, 공유 카드 캔버스(1080×1350).
13. **긴 본편**(응답에 `keywords`가 있을 때. 여섯 주제와 궁합의 본편이 모두 그렇고, 미리보기는 아니다): 머리의 한 줄 요약 자리에 열쇠말 셋(`·`로 이음, Jua), 총평은 첫 크림 카드. 칸마다 제목 아래 `근거` 줄(`.paper__basis`, 옅은 띠) → 본문. 열두 달은 가로 띠가 아니라 아래로 읽는 크림 카드 목록(`.months__list`: 월 · 낱말 · 별, 그 아래 3~4문장). `좋은 때와 조심할 때` 카드는 열두 달 바로 아래. 행운 타일 아래 설명 카드(`.paper--note`). 공유 카드에는 총평 대신 열쇠말을 쓴다. 달 표가 없는 주제(타고난 사주, 이브 연애 일기예보, 산타 선물 확인서)와 궁합은 열두 달과 `좋은 때` 카드 없이 영역 카드에서 바로 행운으로 간다. 점수 게이지의 이름표는 영역 칸의 제목이다. 게이지가 다섯(타고난 사주, 궁합)이면 390에서 3+2로 놓는다(`.gauges--five`). 이름표가 두 줄이면 줄 길이를 맞춘다(`text-wrap: balance`).
14. **잠긴 본편의 차례**(응답에 `outline`이 있는 미리보기): 잠긴 카드 한 장에 본편 제목, "약 N자", 번호 붙인 칸 이름 2열(`.toc`). 숫자는 응답의 `outline.approxChars`만 쓴다. 화면에서 지어내지 않는다.

오행 색은 `--el-*`(면)과 `--el-*-ink`(글자) 짝으로만 쓴다. 원국 표, 오행 막대, 운의 띠에만 쓴다.

면의 종류는 둘뿐이다. 읽을거리·입력은 **크림 카드**, 숫자·보조 정보는 **밤 유리 카드**(`.glass`).

## 상단 중앙 여울이

- 자리: 모든 페이지 헤더 띠 한가운데에 얼굴이 겹쳐 앉는다. 그 아래 "여울이" 알약 이름표, 그 아래 HTML 말풍선(Gaegu). 스크롤하면 얼굴만 0.66배로 띠 안에 남고 이름표·말풍선은 접힌다(말하는 순간에만 잠깐 뜬다).
- 말풍선에는 화면마다 평소 문장이 늘 떠 있다(`mountChrome('…')`). 한 줄에 들어가게 18자 안팎으로 쓴다. 풀이 본문은 넣지 않는다.
- 구현: `apps/web/src/yeoul.ts`. 다른 모듈은 `mood('thinking')`, `mood('happy', '한마디')`, `line('평소 문장')`으로 부른다(`yeoul:mood` 이벤트).

| 상태 | 들어가는 때 | 얼굴 움직임(CSS transform) | 전신 그림 교체 | 길이 |
| --- | --- | --- | --- | --- |
| `idle` | 기본 | 숨쉬기 scale 1↔1.03 | 평소 그림 | 3.6초 루프 |
| `tap` | 여울이를 누름 | 눌렸다(squash) 튀어 오름 | `expr-surprised-poke` | 0.8초 |
| `listen` | 입력칸 포커스 | 살짝 기울이고 위로 | `expr-guide` | 머묾 |
| `thinking` | 풀이 요청 | 좌우 흔들 + 머리 위 작은 별 셋 궤도 | `expr-thinking` | 머묾 |
| `happy` | 밝은 결과 | 깡충 세 번 + 반짝이 | `expr-result-good` | 2.2초 |
| `sad` | 평범한 결과, 오류 | 아래로 처지고 채도 낮춤 | `expr-result-soso` | 2.2초 |
| `thanks` | 결제 시트 열림 | 끄덕 + 반짝이 | `expr-thanks-dates` | 2.0초 |

우선순위는 `thinking` > `thanks` > `happy`/`sad` > `listen` > `tap` > `idle`. 낮은 상태는 높은 연출을 끊지 못한다. 별을 읽는 중에 누르면 귀만 움찔한다(`.is-flick`). `prefers-reduced-motion`에서는 루프와 점프가 꺼지고 그림 교체와 정지 포즈만 남는다. 버튼은 `aria-label="여울이 쓰다듬기"`, 말풍선은 `role="status"`.

## Do

- 첫 화면(390×844)에 헤더 여울이 + 말풍선 + 히어로 + 가격 + 입력 필수 칸 + CTA.
- 문구는 짧게, 해요체. 버튼은 누르면 일어나는 일을 그대로 적는다("무료로 미리보기").
- 입력 전 로그인 없음. 마지막 입력 재사용.
- 1280에서는 가운데 `--col-max` 컬럼 + 양옆 넓은 밤사막.

## Don't

- 손그림 SVG 여울이, 노란 털·초록 옷, 외부 이미지, 이모지 아이콘, 실사 사진.
- 사주아이·피클 AI의 그림·문구 복제(구성과 다듬은 정도만 참고).
- 하단 알약 탭바. 근거 없는 숫자·가짜 후기.
- 본문 풀이를 말풍선에. Jua를 버튼·카드 제목·본문에.
- ember·sage를 글자색으로. 크림·파스텔 위 글자는 `--c-text-on-card`.
- 무한 반짝임(배경 별 5개, 생각 중 궤도 별 제외).

## 화면 검사 목록

| 화면 | 390×844 | 1280×800 |
| --- | --- | --- |
| 랜딩 `/` | 헤더 여울이·말풍선·히어로·가격·입력 필수 칸·CTA가 첫 화면. 아래로 2열 카드 → 무료권 → FAQ → 공유 | 가운데 컬럼, 양옆 밤사막 |
| 카드 그리드 | 6장 + Coming soon 줄. 스티커 4장과 만든 2장이 한 벌로 보이는가 | 2열 유지 |
| 입력 `/read.html?theme=` | 주제 머리 카드 + 입력 카드 + 고정 CTA | 동일 |
| 성별 미선택 제출 | 칸 아래 "성별을 골라 주세요" | 동일 |
| 기다림 | `expr-thinking` + 별 잇기, 헤더 여울이 `thinking` | 동일 |
| 미리보기 | 표정 여울이, 요약, 점수, 잠긴 카드(신년운세는 차례와 분량), 고정 해금 CTA | 동일 |
| 결제 시트 | 아래에서, `expr-thanks-dates`, 닫기, 스크롤 잠금 | 가운데 모달 |
| 전체 결과 `?demo=full`(dev만) | 신년운세: 열쇠말 머리, 총평, 근거 줄이 있는 칸, 12달 세로 목록, 좋은 때 카드, 행운 설명, 공유 카드. 짧은 본편: 12달 가로 스크롤, 행운 타일 | 동일 |
| 궁합 | 나/상대 탭 1화면 | 동일 |
| 결과 기둥 카드 | 나의 오행·일주 동물·타고난 성향 칩 + 오행 색 원국 표(십성 위아래, ± 음양, 12운성) + '만세력으로 자세히 보기' | 동일 |
| 만세력 `/manse.html` | 원국 표(지장간·12신살·공망), 관계, 신살 2열, 오행·십성 막대, 신강신약 띠, 대운·세운·월운 띠(올해·이번 달이 가운데), 낱말을 누르면 용어 시트 | 가운데 컬럼 |

## 검증

```bash
npx playwright install chromium        # 처음 한 번
LLM_PROVIDER=mock npm run dev:api > /tmp/bs-api.log 2>&1 &
npm run dev:web > /tmp/bs-web.log 2>&1 &   # 5173 고정
node .claude/skills/byeolsamak-design/scripts/screenshot.mjs http://localhost:5173 v3-N-name   # 3–4분 걸린다
```

- `design-shots/<label>/`에 `m390-*`, `d1280-*`, `*-flow-0..4`, `*-full-newyear`, `*-full-compat`, `*-yeoul-*`, `report.json`.
- `report.json`: m390 landing·read-*의 `ctaVisibleAboveFold` = true, flow `resultShown` = true, `errors` = [], `checks.genderError` = "성별을 골라 주세요", `checks.firstViewImagesKB` ≤ 300, `yeoul` 줄의 단계별 `data-mood`.
- 스크립트는 `reducedMotion: 'reduce'`로 찍는다. 움직임은 브라우저에서 직접 본다.
- **m390 그림과 목업을 둘 다 열어** 캐릭터 품질, 카드 비율·모서리·그림자, 배경 깊이, 타이포 위계, 간격, 정렬, 색 대비, 어색한 모양을 항목별로 비교하고 `docs/design/v3-critique.md`에 적는다. 화면군마다 두 번 이상.
- 마치기 전 `npm test`, `npm run typecheck`, `npm run build`, `LLM_PROVIDER=mock npm run eval`.
- `design-shots/`는 `.gitignore`.
