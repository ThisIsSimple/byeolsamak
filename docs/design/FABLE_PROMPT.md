별사막 웹 화면(`web/`)을 v2 "귀여운 밤사막" 방향으로 리디자인해 줘. 이건 저장소 주인(전윤민)이 직접 지시한 작업이라, AGENTS.md/CLAUDE.md의 "프론트는 지금 만들지 않는다"는 이번 작업에 한해 `web/` 화면·스타일에는 적용하지 않아. 나머지 규칙(계산·프롬프트·API 불변, 비밀값 금지)은 그대로 지켜.

너는 비대화형(-p)으로 돌고 있어. 질문하지 말고, 애매하면 브리프·스킬에 맞는 쪽으로 정하고 마지막 보고에 적어. 끝까지 혼자 진행해.

## 먼저 읽기
1. `.claude/skills/byeolsamak-design/SKILL.md` (규칙, 구성 요소, 여울이 포즈, 검사 목록, 스크린샷 방법)
2. `docs/design/DESIGN_BRIEF.md` (v2 방향, 화면 구성, 카드 색·모양 표, 전환 규칙, 완료 기준)
3. `docs/design/refs/sajukid-landing.png`와 `sajukid-landing-full.png`(전체 스크롤) — **UI 구성의 기준**. 이 화면의 구성(마스코트 히어로 → 티켓 배너 → 2열 파스텔 상품 카드 + 오려 낸 그림 + 코인 배지 → FAQ)을 별사막 말로 옮긴다. 그림·문구·색은 복제하지 않는다.
4. `docs/design/baseline/` (지금 화면), `docs/design/REFS.md`
5. `web/` 전체, `web/src/api.ts` 타입, `docs/reading-schema.md`, `docs/product.md`(여울이 생김새 금지 사항)

## 규칙
- 바꾸는 곳: `web/**`, 필요하면 `vite.config.ts` input. `web/src/api.ts`의 `readPerson()`은 기본값(이름 비면 "손님", 출생지 비면 "서울")과 날짜 8자리·시간 4자리 변환을 위해서만 고쳐.
- 건드리지 말 것: `src/**`, `fixtures/`, `test/` 기대값, `.env*`, `wrangler.jsonc`, 비밀값. 배포(`wrangler deploy`)·`git push` 금지.
- 결제·로그인은 UI 상태만. 프레임워크·런타임 의존성 추가 금지(playwright devDependency는 이미 있음). 글꼴은 SKILL.md의 CDN 링크만. 실사·외부 이미지·이모지 아이콘 금지 — 그림은 전부 직접 만든 SVG.
- 입력칸 `name` 유지, SKILL.md의 `data-testid`를 단다.
- 지금 브랜치 `design/cute-night-desert`에서 작업. 단계마다 `git add -A && git commit -m "design(web): <단계 요약>"`. `design-shots/`는 `.gitignore`에 넣어 커밋하지 않는다.

## 개발 서버
- API: `LLM_PROVIDER=mock PORT=3000 npm run dev > /tmp/byeolsamak-api.log 2>&1 &`
- 웹: `npm run dev:web -- --port 5173 --strictPort > /tmp/byeolsamak-web.log 2>&1 &`
- `curl -s localhost:5173 >/dev/null`로 뜬 걸 확인한 뒤 스크린샷. 작업이 끝나면 두 프로세스를 꼭 종료해.
- 스크린샷: `node .claude/skills/byeolsamak-design/scripts/screenshot.mjs http://localhost:5173 <label>`

## 단계 (각 단계 끝에 스크린샷 → PNG를 직접 Read로 열어 SKILL.md 검사 목록과 대조 → 고칠 것 고치고 → 커밋)
0. 준비: `.gitignore`에 `design-shots/`. 서버 띄우고 `step-0-before`.
1. 기반: `web/src/tokens.css`(스킬 tokens.css 복사), 글꼴 링크(3개 HTML), 리셋, **밤사막 배경**(그라데이션·별·별자리 선·언덕 2겹·오아시스 빛·초승달, 전부 CSS/SVG), 헤더·푸터, 버튼·세그먼트·입력칸·대추야자 배지·하단 고정 CTA 기본형. → `step-1-foundation`
2. **여울이 포즈 SVG**: `web/public/yeoul/sit.svg` 하나를 먼저 만들고(기존 mascot.svg 얼굴 기준, 몸통·꼬리·앞발 추가) 랜딩에 띄워 확인한 뒤, 같은 얼굴로 listen·connect·wave·date·heart·star·moon·sleep을 만든다. → `step-2-yeoul`
3. **랜딩**: 히어로(언덕 위 여울이 + 말풍선 + 가격 배지) → 빠른 입력 카드(티켓 모양, 주제 칩, 필수 칸 3개, "자세히") → 첫 풀이 무료권 티켓 → **2열 상품 카드 그리드**(브리프 5장의 주제별 색·오려 낸 모양·포즈·배지·부제, 신년운세 2칸 폭 + NEW, 이브 한정 배지, Coming soon 카드) → 공유 버튼 → FAQ → 푸터. 랜딩 입력 카드에서 바로 미리보기 요청이 되게(주제 칩 값으로 `/api/v1/readings/:theme`). → `step-3-landing` (m390 landing의 `ctaVisibleAboveFold` true)
4. **입력 페이지 + 폼 동작**: `read.html`은 같은 입력 카드 컴포넌트 + 위에 주제 카드 머리. 생년월일 8자리·시간 4자리 자동 포맷, 모름 토글, 세그먼트, 음력일 때만 윤달, 기본값, `localStorage` 재사용, 칸 옆 오류 문장. → `step-4-input`
5. **기다림 + 미리보기 + 결제 시트(UI만)**: `renderReading()`을 컴포넌트 함수로 나눠 브리프 3장대로. 잠긴 카드, 고정 해금 CTA(`cta-unlock`) → `PaySheet`(`pay-sheet`). → `step-5-preview` (flow-4-paysheet 스크린샷이 나와야 함)
6. **전체 결과 + 공유**: `import.meta.env.DEV`일 때만 `?demo=full`이면 `preview:false`로 요청해 전체 결과 렌더(프로덕션 번들엔 이 분기가 없게). 섹션 카드, 12달 가로 스크롤, 행운 2×2 타일, factLine 작게, 공유 카드(캔버스 1080×1350 PNG 저장) + OG 메타. → `step-6-full` (`read.html?theme=new-year-2027&demo=full`을 직접 Playwright로 한 장 더 찍어 확인)
7. **궁합**: 나/상대 탭, 여우 두 마리 그림, 1화면. → `step-7-compat`
8. **마무리**: 1280 데스크톱(가운데 컬럼 + 넓은 밤사막), `prefers-reduced-motion`, 접근성(라벨, 포커스 링, 44px, aria), 첫 화면 이미지 합계 300KB 이하 확인, `npm test`, `npm run typecheck`, `npm run build` 전부 통과. → `step-8-final`, 커밋.

## 마지막 보고 (표준 출력으로)
- 커밋 목록(`git log --oneline cursor/saju-foundation-0219..HEAD`)
- 단계별 스크린샷 폴더, `step-8-final/report.json` 요약
- `npm test` / `typecheck` / `build` 결과
- 브리프 10장 완료 기준 체크(된 것/안 된 것)
- 직접 판단한 것, 건너뛴 것, 알려진 문제
