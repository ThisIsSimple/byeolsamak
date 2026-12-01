# 여울이 v3 에셋 (생성 컨셉아트 기반)

출처: 박스 `/workspace/yeoul-concept/`(생성 컨셉아트). 배경 제거는 rembg(isnet-anime / u2net / isnet-general-use 중 장면별로 고른 결과) + 가는 선 제거 후처리. 손으로 다시 그리지 않는다.

## 목표 화면
- `target-mockup-labeled.png` (720×1280) — **v3 품질 기준**. 짙은 남색 별밤 + 모래 언덕, 상단 중앙 여울이 + "여울이" 알약 라벨 + 손글씨 말풍선, 그 아래 2열 크림 파스텔 상품 카드(카드마다 여울이 스티커 일러스트, 오른쪽 위 대추야자 배지, 아래 반투명 이름판).
- `target-mockup-raw.png` 같은 화면 글자 없는 판.
- `face-header-390.png`, `face-demo-tap.png` — 헤더 얼굴 여울이 자리와 반응 예시. `mini-header-blob-390.png`은 대안(쓰지 않음).
- `overview.jpg` 컨셉 전체, `ANIMATION_CONCEPT.md` 상태 머신·모션 스펙(정본).

## apps/web/public/yeoul/ (모두 WebP, 투명 배경은 표시)
| 파일 | 크기(@1x CSS px) | 쓰임 |
| --- | --- | --- |
| `face@1x/2x/3x.webp` (투명) | 97×80 | **헤더 상단 중앙 여울이**(얼굴만, 01-front-a 생성 아트). 64–80px로 표시 |
| `hero@1x/2x/3x.webp` (투명) | 214×260 | 랜딩 히어로 전신(키 아트 01-flat-vector) |
| `expr-idle` `expr-greeting` `expr-guide` `expr-thinking` `expr-result-good` `expr-result-soso` `expr-thanks-dates` `expr-surprised-poke` `@1x/2x.webp` (투명) | 약 100×140 | 상태별 전신 표정. 히어로 상태 전환, 기다림(thinking), 결과(good/soso), 결제·지급(thanks-dates), 탭(surprised-poke), 안내(guide) |
| `sticker-newyear-star` `sticker-eve-moon` `sticker-natal-dune` `sticker-love-heart` `@1x/2x.webp` (투명) | 높이 118 | 상품 카드 스티커 일러스트(모양판 + 여울이). 카드 배경은 CSS로 |
| `card-*@1x/2x.webp` (불투명, 목업 카드 배경 포함) | 약 142×118 | 스티커 대신 통째로 쓸 때 |

주제 ↔ 스티커: 2027 신년운세=newyear-star, 이브 연애 일기예보=eve-moon, 타고난 사주=natal-dune, 2027 연애운=love-heart. **2027 돈·일, 궁합**은 스티커가 없다 → 같은 카드 문법(파스텔 카드 + CSS 모양판 + `expr-thanks-dates`/`expr-greeting` 전신)으로 만들고 스티커 카드들과 나란히 놓아 어색하지 않은지 스크린샷으로 확인한다.

사용 예:
```html
<img src="/yeoul/face@1x.webp" srcset="/yeoul/face@1x.webp 1x, /yeoul/face@2x.webp 2x, /yeoul/face@3x.webp 3x" width="97" height="80" alt="여울이">
```
v3 구현은 `apps/web/src/ui.ts`의 `art()`가 `srcset`(폭 서술자)·`sizes`·`width`/`height`·`loading`을 붙인다. 전신 표정(`expr-*`)은 2x 원본이 280px라 140px 이하로 쓴다. `yeoul-face.svg`, `yeoul-mini.svg`는 참고용이고 화면에서는 쓰지 않는다. 헤더에는 생성 아트(face@*.webp)가 기본이고, SVG는 생성 아트와 똑같이 보일 때만 애니메이션 레이어로 쓴다.
