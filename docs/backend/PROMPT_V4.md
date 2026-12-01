# 별사막 백엔드 v4: 사주 알고리즘 정확도 + 성능 (API만)

너는 `~/Projects/byeolsamak` 모노레포(npm workspaces, 브랜치 `design/v3-illustrated`)에서 일한다.
범위: `packages/saju-engine`, `packages/contracts`, `apps/api`, `fixtures`, `docs/backend/` 만. **`apps/web`은 건드리지 않는다** (contracts 타입 변경 때문에 web 타입체크가 깨지면 최소 수정만 허용하고 커밋 메시지에 적는다). v3 UI 작업을 덮어쓰지 않는다.

## 절대 규칙
- git push 금지. wrangler deploy 금지(`--dry-run`만). wrangler secret 금지. .env / .dev.vars 읽거나 만들지 않는다. 비밀값을 커밋하지 않는다.
- API에 결제·대추야자·가격 로직을 추가하지 않는다(파트너용으로 결제 무관 유지). "로그인 첫 풀이 무료"는 웹 제품 규칙이지 API 로직이 아니다.
- 기둥(연·월·일·시주), 오행 개수, 대운, 세운, 월운은 계속 엔진이 계산한다. 모델이 계산하게 만들지 않는다.
- 이 Mac에는 GEMINI_API_KEY가 없다. 테스트와 eval은 `LLM_PROVIDER=mock`으로 돌린다. 실제 Gemini 측정은 네가 끝낸 뒤 별도로 한다. 그러니 Gemini 호출 코드는 단위 테스트(가짜 fetch)로 검증한다.
- 작은 단위로 커밋한다(기능 하나당 커밋 하나, 각 커밋에서 test/typecheck가 통과). 커밋 접두어 `engine:` / `api:` / `eval:` / `docs:`.
- 다른 Claude 세션, Blender, Claude.app 프로세스를 건드리지 않는다. 너가 띄운 dev 서버는 끝에 종료한다.

## 참고 자료 (읽기 전용, 레포 밖)
- `~/Projects/byeolsamak-ref/saju-verify/` — 만세력 교차 검증 파이프라인. `personas/personas.json`(59명), `reports/latest.md`, `reports/latest.json`, `reports/latest-results.json`(라이브러리·프로필별 기둥·대운 원자료; astro-ref = 독립 천문 기준값), `golden/kasi-golden.json`, `src/lib/time.js`(IANA 법정시·서머타임·균시차).
  - 알려진 사실: 엔진은 manseryeok 2.0.0, 프로필 `tst`(진태양시) 기준 manseryeok 다수값 일치 99.5%. 남은 불일치는 6tail의 한국 윤달 예외, 베이징 시각 해석 9건, 점봄 윤달 1건 등 — 우리 엔진 버그인지 다른 라이브러리 문제인지 직접 확인할 것.
- `~/Projects/byeolsamak-ref/before/` — 현재 코드로 실제 Gemini(gemini-3.8-flash)를 돌린 BEFORE eval: `eval.md`, `eval.json`, `eval.dump.json`(실제 한국어 출력 전문). **반드시 실제 문장을 읽고** 품질 문제를 찾는다.
- 측정된 사실: BEFORE 11/30 기준 p50 17.5s / p95 29.9s, 입력 토큰 6.9k~12.8k/호출(차트 JSON 통째 + factLine 3번 반복), 약 16.5원/건.
- 내가 실제 Gemini로 확인한 사실(gemini-3.8-flash): 기본 설정은 thinking이 켜져 있어 짧은 질문에도 thoughtsTokenCount 833(출력 157)이 붙는다. `generationConfig.thinkingConfig.thinkingLevel = "low"`면 thoughts 0, 응답이 크게 빨라졌다. `"minimal"`은 400 "not supported for this model". `thinkingBudget: 0`도 받아들여지지만 thinkingLevel 쪽을 쓴다. thoughts 토큰은 출력 단가로 과금된다.

## 1. 알고리즘 (최우선)
`packages/saju-engine/src/chart.ts`를 검토하고, 틀린 곳은 고치고, 각 수정에 회귀 테스트를 단다. 최소한 아래를 확인한다:
1. **saju-verify 회귀 테스트**: personas.json 59명을 엔진(기본 옵션 = tst, 자정 경계)으로 돌려 latest-results.json의 astro-ref(tst 프로필) / 다수값과 연·월·일·시주, 대운 방향, 대운수를 비교하는 vitest를 만든다(필요한 데이터만 `packages/saju-engine/test/fixtures/`로 복사, 작게). 불일치마다 원인(우리 버그 / 관법 차이 / 상대 라이브러리 오류)을 판정하고, 우리 버그면 고친다. 관법 차이는 테스트에서 명시적 예외 목록으로 남긴다.
2. **입춘·절입 경계**: 절입 시각 전후 분 단위 케이스(연주·월주). 절입일에 **시간을 모르는 경우** 12:00 가정 때문에 월주/연주가 틀릴 수 있다 → 그날 0:00과 23:59의 월주·연주가 다르면 차트에 `uncertain: ['month'|'year']` 같은 플래그와 assumptions 문구를 넣고, 풀이 프롬프트가 그 기둥을 단정하지 않게 한다.
3. **윤달**: 음력 입력에 isLeapMonth=true인데 그 해 그 달이 윤달이 아니면 조용히 평달로 계산하지 말고 ChartError(400). 음력 30일이 없는 달도 400. 윤달이 실제로 있는 해(예: 2020 윤4월, 2023 윤2월, 2025 윤6월) 테스트.
4. **서머타임·과거 표준시**: 1948–1960, 1987–1988 한국 서머타임, 1954–1961 UTC+8:30. manseryeok의 applyHistoricalDst 결과를 saju-verify `src/lib/time.js`와 대조하는 테스트.
5. **시주·자시**: 23:00–01:00 경계, 진태양시 보정 후 날짜가 넘어가는 경우(예: 00:10 출생인데 보정 후 전날 23:4x) 일주가 어떻게 되는지 확인하고 assumptions에 정확히 적는다.
6. **대운**: 순행/역행(연간 음양 × 성별), 대운수 계산 방식, 그리고 `activeIn2027`의 나이 기준. 현재 `koreanAge = 2027 - 출생 양력연도 + 1`(세는나이)로 `item.age`와 비교하는데, manseryeok의 `luckPillars.age/startAge`가 만 나이인지 세는나이인지 소스(node_modules/manseryeok)에서 확인하고 기준을 맞춘다. 틀렸으면 고치고 테스트.
7. **2027 신년**: 세운 丁未, 입춘 2027-02-04 KST 시각, 12절월 월운 간지(壬寅…癸丑), 1월(소한 전 庚子월? 실제 값 확인) 분할이 맞는지 KASI 골든값과 대조.
8. **오행 개수**: 표면 8글자(시간 모름이면 6글자) 합계 검사, 궁합 두 사람 각각.
9. **궁합**: 두 차트를 섞지 않는지, 같은 사람 두 번, 시간 모름 한쪽 등.
10. 입력 범위: 지원 연도 범위(manseryeok 표 범위 밖, 예: 1800-01-01이 200이 나온다고 보고됨)를 확인하고 범위 밖은 400.
결과를 `docs/backend/algorithm-audit-2026-12-01.md`에 표로 남긴다: 항목 / 확인 방법 / 발견(버그·정상·관법 차이) / 수정 커밋.

## 2. 풀이 품질
- BEFORE dump의 실제 문장을 읽고: 여울이 말투(intro/outro만, 본문은 해요체), 반복되는 상투구, 지어낸 간지·사실(입력에 없는 신살·격국을 단정 등), factLine과 본문 불일치, 미성년자(2027 세는나이 15세 미만)에게 연애·투자·계약, 성인에게도 공포·단정(질병·사고·이혼 예언) 표현이 있는지 본다. 발견한 문제를 짧은 인용과 함께 `docs/backend/quality-review-2026-12-01.md`에 적는다.
- 고칠 것은 프롬프트와 검증기(`claims.ts`, `age.ts`)로 고친다. 예: 금지 표현 검사(죽음·사고·병명·이혼 단정 등 최소 목록) → 재시도 사유. 검증기가 너무 엄격해 재시도가 늘면 latency가 나빠지니 균형을 본다.
- mock provider 출력도 새 프롬프트 계약에 맞춘다.

## 3. 성능 (latency p50/p95, 비용)
가설을 그대로 믿지 말고, 실제로 p50/p95를 움직이는 것부터 한다. 큰 재작성은 하지 않는다.
1. **thinkingLevel**: GeminiProvider에 `thinkingConfig.thinkingLevel` 설정(env `GEMINI_THINKING_LEVEL`, 기본 `low`, `off`/빈 값이면 필드 생략). 400 "not supported"면 필드를 빼고 한 번 재시도.
2. **타임아웃**: AbortSignal.timeout. 전체 요청 예산(env `READING_DEADLINE_MS`, 기본 45000) 안에서 첫 시도 타임아웃을 잡고, 남은 시간이 부족하면 재시도하지 않는다. 타임아웃은 504 `upstream_timeout`, Gemini 오류 본문은 응답에 노출하지 않는다(로그만).
3. **프롬프트 다이어트**: 차트 JSON 통째 대신 주제에 필요한 사실만 담은 압축 표현(예: 기둥 4개+십신, 오행 개수, 대운 현재+다음 1개, 2027 세운, 월운 12개는 months가 있는 주제만, assumptions/uncertain). preview는 더 작게. factLine 반복 3회 → 1회. 예시 JSON 축소. 목표: 본편 입력 토큰 절반 이하. allowedHanja 검사가 여전히 통과하도록 프롬프트에 넣지 않은 간지는 모델도 쓸 이유가 없게.
4. **maxOutputTokens**: 주제별 상한(본편 months 있는 주제 > 없는 주제 > preview). 잘림이 재시도를 부르지 않는지 확인.
5. **캐시**: 닉네임을 캐시 키와 Gemini 입력에서 뺀다(모델에는 "손님" 같은 플레이스홀더 토큰을 주고 응답 렌더 시 닉네임으로 치환, factLine도 그에 맞게). 같은 명식+주제+preview면 닉네임이 달라도 hit. `ReadingCache` 구현: 메모리 → Workers KV 바인딩(`READING_CACHE`, 있으면 사용) → 없으면 Workers Cache API(`caches.default`, 합성 URL 키). wrangler.jsonc에는 KV id를 만들지 말고(계정 변경 금지) 주석으로 "배포 전에 만들 것"만 남긴다. 캐시 TTL과 개인정보: 캐시 값에 닉네임·생년월일 원문을 넣지 않는다.
6. **in-flight dedupe**: 같은 키로 동시에 들어온 요청은 같은 Promise를 공유(isolate 내).
7. **스트리밍**: 구현하지 않아도 된다. 대신 문서에 "필요하면 어떻게"만 적는다. 제품 UX상 preview를 먼저 보여주는 흐름이 이미 있으니 preview 지연을 따로 보고한다.
8. 측정 도구: `npm run eval`에 `--dump <path>`(실제 출력 전문 JSON 저장), `--repeat-cache`(같은 케이스를 닉네임만 바꿔 한 번 더 돌려 hit 확인) 옵션을 추가한다. 리포트에 thoughts 토큰을 출력 토큰과 분리해 표시(GeminiProvider usage에 `thoughtsTokens` 추가). 기존 19케이스 구성(페르소나 3 × 주제 5 + 신년 preview 3 + 궁합 1)은 유지.

## 4. 마무리
- `npm test`, `npm run typecheck`, `npm run build`(루트, 전체 워크스페이스) 모두 통과. `LLM_PROVIDER=mock npm run eval` 통과(리포트 파일이 바뀌면 커밋하지 말고 되돌린다).
- `docs/backend/v4-notes.md`: 바꾼 것, 남은 위험, 사용자 결정이 필요한 것(진태양시 기본값 유지 여부, 시간 모름 처리, 목표 지연) — 각각 추천과 근거.
- 마지막 메시지(한국어): 커밋 목록(`git log --oneline 8d5c50b..HEAD`), 알고리즘에서 실제로 틀렸던 것과 고친 것, 성능 변경 요약, mock eval 결과, 남은 위험.

- 참고: `~/Projects/byeolsamak-ref/before/` 파일은 측정이 끝나는 대로(약 15분 안에) 들어온다. 아직 없으면 1단계 알고리즘부터 하고, 2단계 전에 다시 확인한다.
