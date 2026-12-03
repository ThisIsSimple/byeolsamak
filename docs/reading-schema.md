# 풀이 JSON

모델 출력은 zod로 검사한다. 스키마는 `apps/api/src/reading/schema.ts`가 정본이다. 화면이 읽는 응답 모양은 `packages/contracts/src/response.ts`에 있다.

## 공통 필드

```json
{
  "intro": "대추야자 고마워요. 오늘 밤은 별이 맑아서 잘 보여요.",
  "summary": "한 해의 흐름을 세운과 대운으로 짧게 정리한 문장.",
  "sections": [
    { "id": "core", "title": "원국", "body": "해요체의 풀이." }
  ],
  "scores": [
    { "key": "overall", "label": "한 해", "score": 60, "note": "있어도 된다" }
  ],
  "lucky": { "color": "남색", "direction": "북쪽", "number": 9, "item": "밤하늘" },
  "months": [
    { "month": 1, "keyword": "숨 고르기", "body": "이 달에 지나는 간지만 인용한다.", "score": 45 }
  ],
  "outro": "2027년엔 당신 쪽으로 바람이 불어요.",
  "factLine": "모래 사주 연주 乙亥(을해) 월주 己卯(기묘) 일주 乙巳(을사) 시주 癸未(계미) | 오행 목 3 화 1 토 2 금 0 수 2 | 2027세운 丁未(정미)"
}
```

위 `factLine`은 1995-03-15 14:30 서울, 진태양시, 자정 경계의 실제 계산값이다. 다른 입력이면 서버가 만든 문자열과 한 글자도 다르면 실패다.

- `intro`, `outro`는 280자 이하. 여울이 말투는 여기에만 둔다. 요청 본문에 `persona`를 적으면 목소리가 바뀐다(`sarak`은 모든 문장 칸에 전용 규칙과 검사가 붙는다. 없는 id나 허용되지 않은 id는 400 `unknown_persona`). [personas.md](personas.md).
- `summary`는 500자 이하.
- `sections`는 본편 2–6개, 미리보기 1–2개. `body`는 900자 이하.
- `scores`는 1–6개. `score`는 0–100 정수.
- `lucky.number`는 0–99 정수.
- `months`는 `new-year-2027`, `money-work-2027`, `love-2027`의 본편에서만 길이 12다. 1월부터 12월이 각각 한 번씩이다. 각 달은 `keyword`, `score`, `body`(조언 한 문장)만 가진다. `body`에 절기 이름과 간지를 다시 적지 않는다. 미리보기, 타고난 사주, 이브 연애 일기예보, 궁합은 달을 생략하거나 최대 1개다.
- 서버는 검증 전에 가까운 키를 고친다. `sections[].content`는 `body`, 달의 `summary`/`fortune`/`advice`는 `body`다. `lucky.item`과 `lucky.direction`은 다른 이름으로 와도 같은 칸으로 옮긴다. 값이 없으면 만들지 않는다.
- Gemini에는 이 zod 스키마로 만든 `responseSchema`와 `responseMimeType: application/json`을 보낸다. 기본 모델은 `gemini-4-hydrogen`이다.
- 2027년 세는나이가 15세 미만이면 연애, 크리스마스 연애, 돈·일의 투자·계약 주제를 친구·가족·공부·용돈으로 바꾼다. 본문에 그 표현이 남으면 한 번 다시 받는다.

## factLine

한 사람:

```text
{닉네임} 사주 연주 {한자}({한글}) 월주 {한자}({한글}) 일주 {한자}({한글}) 시주 {한자}({한글}) | 오행 목 N 화 N 토 N 금 N 수 N | 2027세운 丁未(정미)
```

시간을 모르면 `시주 없음`이다. 궁합은 두 줄을 ` || `로 잇고, 세운은 두 번째 사람에게만 붙인다.

## 사실 검사

`apps/api/src/reading/claims.ts`가 본편과 미리보기를 같이 본다.

1. `factLine`이 서버 문자열과 같은가.
2. 본문에 나온 한자 간지 두 글자가 차트 허용 목록 안인가. 허용 목록은 원국, 대운, 2027 세운, 2027 절월, 입춘 전 구간이다.
3. `연주` `월주` `일주` `시주` 뒤에 한자 간지가 오면 그 사람의 원국과 같은가. 2027년 월운에는 이 라벨을 붙이지 않는다.
4. `오행 목 N 화 N 토 N 금 N 수 N`이 있으면 그 사람의 표면 오행과 같은가.

스키마나 사실 검사가 실패하면 실패 이유를 붙여 한 번만 다시 요청한다. 두 번째도 실패하면 HTTP 502 `invalid_model_output`이다.

## 일일 풀이: `POST /v1/readings/daily`

주제가 아니라 따로 둔 경로다. `THEME_IDS`와 `GET /v1/themes`에 없다. 인증은 다른 풀이 경로와 같다. 프로덕션(`apps/api/src/api/app.ts`)과 스테이징 샌드박스(`apps/api/src/sandbox/app.ts`)에 같은 경로가 있다. 계약은 `packages/contracts`의 `dailyBodySchema`, `dailyReadingResponseSchema`.

```json
{ "on": "2026-12-01", "persona": "sarak", "preview": true,
  "person": { "calendar": "lunar", "isLeapMonth": false, "date": "1994-07-11", "hourBranch": "未" } }
```

요청:

- `on`(필수): 풀이할 날, 한국 날짜 `YYYY-MM-DD`. 모양이 틀리면 400 `invalid_input`, 없는 날짜(`2026-02-30`)나 범위 밖(양력 1908-04-01 ~ 2100-12-31 밖)이면 400 `invalid_chart`.
- `person`: 이 경로에서만 `nickname`, `gender`, `birthplace`가 선택이다. 주제 풀이와 궁합에서는 그대로 필수다.
  - `gender`: 받아도 대운을 계산하지 않는다. 일일 풀이에는 대운이 없다. 프롬프트와 문장에 성별을 쓰지 않는다.
  - `birthplace`가 없으면 진태양시 보정을 하지 않는다(`options.trueSolarTime`이 꺼진 것과 같다).
  - `nickname`이 없으면 `factLine`은 `사주 연주 …`로 시작한다. 닉네임이 있어도 `line`·`body`에는 이름을 넣지 않는다(이름으로 바꾸면 길이가 달라진다).
  - `hourBranch`: `子`~`亥` 또는 `null`. `time` 대신 보낸다. 칸이 있으면(`null` 포함) `time`보다 먼저다. `null`이면 시각 모름이고 시주는 `null`이다.
  - `time`도 `hourBranch`도 없으면 시각 모름이다(`time: null`과 같다. 400이 아니다).
- `persona`: 다른 경로와 같다. 없으면 `yeoul`, 적었을 때만 응답에 되돌려 적는다. `sarak`은 clientId `tsugumi`만. 그 밖에는 400 `unknown_persona`.
- `preview`: 받아서 응답에 되돌려 적고 캐시 키와 샌드박스 시드를 가른다. 지금은 문장의 모양을 바꾸지 않는다.
- `locale`은 칸이 없다. 다른 모르는 칸과 같이 무시하고 늘 한국어로 답한다.

시진(`hourBranch`)으로 받았을 때의 전제(차트의 `caveats`와 `assumptions`에 한국어로 적힌다):

- 일주는 입력한 날짜 그대로다. 진태양시 보정을 하지 않고, `子`시에도 일주를 전날이나 다음 날로 옮기지 않는다. `options.dayBoundary`도 보지 않는다.
- 시주는 일간과 시진으로 세운다(오서둔, 五鼠遁). 시진의 가운데 시각을 만들어 `time` 경로에 넣지 않는다.
- 연주와 월주는 시각 모름과 같이 그날 12:00 기준이다. 그날이 절입일이면 `uncertain`에 `year`·`month`가 들어간다.
- 예: 양력 1994-08-17 `hourBranch: "子"` → 일주 乙亥, 시주 丙子. 같은 날 `time: "00:00"` 서울은 진태양시로 전날이 되어 일주가 甲戌이다.

응답:

```json
{
  "theme": "daily", "title": "일일 풀이", "on": "2026-12-01", "preview": true, "persona": "sarak",
  "cache": "miss", "attempts": 1, "provider": "gemini", "model": "gemini-4-hydrogen", "sample": false,
  "charts": [{ "pillars": { "…": "…" }, "elements": { "…": 0 }, "caveats": ["…"] }],
  "today": {
    "pillar": { "hanja": "己酉", "ko": "기유",
      "stem": { "hanja": "己", "ko": "기", "element": "토" }, "branch": { "hanja": "酉", "ko": "유", "element": "금" } },
    "element": "토"
  },
  "reading": { "line": "60자 이내의 한 줄.", "body": "200자 이내의 본문.", "factLine": "사주 연주 甲戌(갑술) … | 오행 목 2 화 0 토 2 금 1 수 3" },
  "usage": { "…": 0 }
}
```

- `today.pillar`: `on`의 일진. `calculateToday()`가 계산한다. 모델이 고르지 않는다.
- `today.element`: 그날 힘이 실리는 오행 하나. **규칙은 일진 천간의 오행이다.** 지지, 지장간, 원국과의 관계는 보지 않는다. 사람과 무관하게 날짜만으로 정해진다. 값은 `목`·`화`·`토`·`금`·`수`다. 이 API는 추구미의 결을 고르지 않는다.
- `charts[0]`: 원국과 전제만 있다. 대운(`daeun`), `fortune2027`, `tenGods2027`은 없다. `nickname`과 `gender`는 요청에 있었을 때만 있다.
- `reading.line`(필수)은 60자 이내, `reading.body`(없을 수 있다)는 200자 이내다. 공백과 부호를 포함해 센다. `summary`, `sections`, `scores`, `lucky`, `months`는 없다.
- `reading.factLine`은 서버가 붙인다(모델이 쓰지 않는다). 2027 세운은 붙이지 않는다.

검사(`apps/api/src/reading/daily.ts`): 길이, 줄바꿈 없는 `line`, 원국과 그날 일진에 없는 한자 간지, 겁주는 말과 단정(주제 풀이와 같은 목록), 값·결제, 대운·세운·연도, 성별, 합쇼체. `sarak`이면 주제 풀이와 같은 사락 규칙(`checkSarakText`)이 더 붙는다. **길이를 넘거나 규칙을 어긴 문장은 자르거나 고치지 않는다.** 이유를 붙여 한 번 다시 쓰게 하고, 또 어기면 502 `invalid_model_output`이다. 모든 페르소나가 같다. 오류 문장은 평범한 안내문이다.

프롬프트는 `apps/api/src/reading/daily-prompts.ts`에 따로 있다. 주제 풀이의 프롬프트는 그대로다. 모델에는 원국 기둥, 일간, 표면 오행, 그날의 일진과 오행만 준다. 닉네임, 생년월일, 출생지, 성별, 날짜(`on`), 대운은 주지 않는다.

캐시: 키는 계산 버전, 프롬프트 버전, 엔진, `DAILY_PROMPT_VERSION`, 제공자 id, 모델명, `daily`, `on`, preview, 프롬프트 문장(원국 기둥·오행과 그날 일진), 그리고 기본이 아닌 페르소나 id의 SHA-256이다. `persona` 없는 요청과 `yeoul`은 같은 키, `sarak`은 다른 키다. 닉네임과 생년월일 원문은 키에 없다. 저장소는 주제 풀이와 같은 캐시(메모리, Workers Cache 등)를 쓰고 새 KV는 없다. **같은 요청이 늘 `hit`이 되는 것은 아니다.** isolate와 지역, 만료에 따라 다시 만들 수 있고, 그때 문장이 달라질 수 있다. 같은 날 같은 문장을 보여 줘야 하면 부르는 쪽이 받은 풀이를 저장한다.

일일 풀이의 프롬프트를 고치면 `DAILY_PROMPT_VERSION`(`apps/api/src/version.ts`)만 올린다. `PROMPT_VERSION`은 주제 풀이의 것이다.

## 없는 음력 날짜

음력 입력은 `calculateChart()`가 양력으로 바꾼 날을 다시 음력으로 되돌려 연·월·일·윤달이 입력과 같은지 본다. 그 달에 없는 날(29일까지인 달의 30일), 그 해에 없는 윤달은 400 `invalid_chart`다. 모든 풀이 경로에서 모델을 부르기 전에 걸린다. 음력 1994-02-30은 있는 날이다(그 달은 30일까지이고 양력 1994-04-10이다).

## 캐시

키는 계산 버전, 프롬프트 버전, 엔진, 제공자 id, 모델명, 주제, preview, 차트 JSON의 SHA-256이다. 성공한 풀이만 저장한다. 히트면 토큰과 추정 원화는 0이고 `cache`는 `hit`이다.

응답에는 풀이와 함께 차트 JSON이 들어간다. 화면은 기둥을 풀이 문장에서 파싱하지 말고 `charts`를 쓴다.
