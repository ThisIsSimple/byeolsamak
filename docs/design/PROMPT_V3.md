별사막 웹 화면을 v3로 다시 만들어 줘. 저장소 주인(전윤민)이 직접 지시했고, 원문은 이거야:
> "아니 근데 캐릭터랑 UI 퀄리티가 너무 지옥인데... 이거 Fable 5.2로 다시 작업해줘. 컨셉아트 아까 이미지 생성한거 넣고."

비대화형(-p) 실행이야. 질문하지 말고 끝까지 진행하고, 판단한 것은 마지막 보고에 적어. 브랜치는 지금 `design/v3-illustrated`. 단계마다 커밋. **push·배포(wrangler deploy, dry-run 제외)·`.env*`·비밀값 금지.** 바꾸는 곳은 `apps/web/**`, `.claude/skills/byeolsamak-design/**`, `docs/design/**`. `apps/api`, `packages/*`는 건드리지 않는다.

## 왜 다시 하나
v2는 여울이를 손으로 그린 SVG로 만들어서 캐릭터가 조잡했고, 카드·간격·타이포도 상용 앱 수준이 아니었다. v3는 **생성 컨셉아트를 실제 에셋으로 쓰고**, 화면은 `docs/design/concept/target-mockup-labeled.png`처럼 **사주아이·피클 AI 수준의 다듬어진 한국 상용 앱**으로 보여야 한다.

## 먼저 읽고 열어 볼 것
1. `docs/design/concept/target-mockup-labeled.png`, `target-mockup-raw.png` (품질 기준 — 이미지를 직접 Read로 열어 봐)
2. `docs/design/concept/ASSETS.md`, `asset-sheet.png`, `ANIMATION_CONCEPT.md`, `face-header-390.png`, `face-demo-tap.png`, `overview.jpg`
3. `docs/design/DESIGN_BRIEF.md`(전환 규칙·화면 구성은 그대로 유효), `.claude/skills/byeolsamak-design/SKILL.md`
4. 현재 `apps/web/` 전체와 `design-shots/step-yeoul-topcenter/m390-landing.png`(v2 결과 — 이걸 넘어서야 함)
5. frontend-design 스킬이 설치돼 있으면 그 원칙도 적용(별사막 브리프와 충돌하면 브리프 우선).

## 바꿀 것
1. **여울이는 전부 `apps/web/public/yeoul/*.webp` 생성 아트로.** 손그림 SVG 포즈(`public/yeoul/*.svg`, 인라인 SVG 여울이, `tools/make-yeoul.mjs`)는 걷어 낸다(파비콘이 필요하면 face@1x로 만든 PNG/ICO 하나만). `srcset` 1x/2x(/3x), `width/height` 지정, 첫 화면 밖은 `loading="lazy"`, 히어로·헤더는 `fetchpriority="high"`.
2. **헤더 상단 중앙 여울이 = `face@*.webp`** (64–80px, 목업처럼 헤더 바 위에 겹쳐 앉고 아래에 "여울이" 알약 라벨 + HTML 말풍선). 반응은 이미지에 CSS transform으로: idle(숨쉬기 scale 1↔1.03, 3–4s), tap(눌리며 squash → bounce, 0.8s), listen(살짝 기울임 + 위로), thinking(좌우 흔들 + 머리 위 작은 별 궤도 CSS), happy(깡충 + 반짝이), sad(아래로 처짐 + 채도 살짝 낮춤), thanks(대추야자 이모션은 말풍선 문구로). 상태 전환 시 히어로/본문의 전신 표정 이미지(`expr-*`)를 상태에 맞게 **교체**한다(idle→thinking→result-good/soso, 결제 시트→thanks-dates, 탭→surprised-poke). 상태 머신 우선순위·길이는 `ANIMATION_CONCEPT.md`. `prefers-reduced-motion`에서 루프 끄고 이미지 교체만. 라이브러리 금지.
3. **상품 카드**: 목업처럼 2열, 크림/파스텔 카드(모서리 20–24px, 부드러운 그림자 — v2의 두꺼운 장난감 그림자 대신 `0 8px 24px rgba(0,0,0,.28)` 정도 + 1px 안쪽 하이라이트), 카드 위쪽 대부분을 **스티커 일러스트(`sticker-*`)**가 차지, 아래에 반투명 이름판(제목 + 한 줄 부제), 오른쪽 위 원형 대추야자 배지(가격 1알). 돈·일·궁합은 ASSETS.md 지침대로. Coming soon 카드는 남겨도 되지만 목업 결에 맞게.
4. **배경**: 목업처럼 거의 검정에 가까운 남색 밤하늘, 금색 별·별자리 선, 아래 짙은 모래 언덕 실루엣. 지금 CSS 배경이 목업보다 못하면 다시.
5. **타이포**: Pretendard Variable(본문·UI·카드 제목, 600–800 굵기로 위계) + 귀여운 둥근 디스플레이 하나(로고·히어로 헤드라인; Jua 유지 또는 더 어울리는 OFL 폰트) + 말풍선은 손글씨 Gaegu Bold(Google Fonts, 목업 말풍선 결). 글자 크기·굵기·행간·자간 스케일을 정리하고 한 화면에 글꼴 3종 이상 섞지 않는다.
6. **간격·정렬**: 4/8 그리드, 좌우 여백 20px, 카드 간격 12px, 섹션 간 32–40px. 어색한 모양(삐뚤한 clip-path, 과한 테두리, 겹침)은 없앤다.
7. 랜딩 첫 화면 구성은 전환 규칙을 지키면서 목업에 가깝게: 헤더(메뉴·잔액/선물) + 상단 중앙 얼굴 여울이 + 라벨 + 말풍선 → 히어로(전신 `hero`, 별자리·언덕) → 가격 배지 + **빠른 입력 카드**(첫 화면에 필수 칸과 CTA가 보여야 함; 히어로를 줄이든 입력 카드를 히어로 아래 바로 붙이든 390×844 첫 화면 `ctaVisibleAboveFold` true 유지) → 상품 카드 그리드 → 무료권·FAQ·푸터. 입력·미리보기·결제 시트·전체 결과·궁합 화면도 같은 품질로 맞춘다(결과 화면에 `expr-result-good/soso`, 기다림에 `expr-thinking`, 결제 시트에 `expr-thanks-dates`).
8. **폼 고침**: 성별은 기본값 없음 + 필수(안 고르면 칸 옆 오류 "성별을 골라 주세요"). 스크린샷 스크립트(`.claude/skills/byeolsamak-design/scripts/screenshot.mjs`)가 제출 전에 성별(여성)을 클릭하도록 고친다(`data-testid="gender-female"` 등). 이름을 비우면 생기는 "손님님"은 웹에서 처리 가능하면 고친다(렌더 시 "손님님"→"손님"; API는 건드리지 않음).
9. 문서: `SKILL.md`와 `DESIGN_BRIEF.md`를 v3에 맞게 고친다(손그림 SVG 지침 삭제, 에셋 사용법·카드 문법·타이포·모션 갱신, 목업을 품질 기준으로 명시).

## 개발 서버와 스크린샷
- `LLM_PROVIDER=mock npm run dev:api > /tmp/bs-api.log 2>&1 &` , `npm run dev:web > /tmp/bs-web.log 2>&1 &` (웹은 5173 고정, `-- --port`는 통하지 않음). `curl -s localhost:5173`으로 확인.
- `node .claude/skills/byeolsamak-design/scripts/screenshot.mjs http://localhost:5173 v3-<단계>`
- 끝나면 두 서버를 꼭 종료.

## 단계와 자기 비평 (중요)
각 단계 끝에: 스크린샷 → **m390 결과와 `target-mockup-labeled.png`를 둘 다 Read로 열어 나란히 비교** → 아래 항목별로 차이를 목록으로 적고(캐릭터 품질, 카드 비율·모서리·그림자, 배경 깊이, 타이포 위계, 간격, 정렬, 색 대비, 어색한 모양) → 고치고 → 다시 찍는다. **각 화면군마다 비평-수정 패스를 최소 2번** 하고, 비평 내용을 `docs/design/v3-critique.md`에 단계별로 짧게 남긴다.
0. 준비: 에셋 확인(`asset-sheet.png`), 기존 SVG 여울이 제거 계획. → `v3-0-before`
1. 기반: 배경, 헤더 + 상단 중앙 얼굴 여울이(라벨·말풍선·반응), 타이포·간격 토큰. → `v3-1-foundation` (비평 2회)
2. 랜딩: 히어로, 입력 카드, 상품 카드 그리드(스티커), 무료권, FAQ, 푸터. → `v3-2-landing` (비평 2회)
3. 입력·기다림·미리보기·결제 시트·전체 결과·궁합, 상태별 표정 교체. → `v3-3-flows` (비평 2회)
4. 마무리: 1280 데스크톱, reduced-motion, 접근성(라벨·포커스·44px·alt), 첫 화면 이미지 합계(헤더+히어로+보이는 카드) 300KB 이하, `npm test`, `npm run typecheck`, `npm run build` 통과, 문서 갱신. → `v3-4-final`

## 마지막 보고(표준 출력)
- `git log --oneline design/cute-night-desert..HEAD`
- 최종 스크린샷 폴더, `report.json` 요약
- test/typecheck/build 결과
- 목업 대비 남은 차이(솔직하게), 비평 패스 요약, 직접 판단한 것, 알려진 문제
