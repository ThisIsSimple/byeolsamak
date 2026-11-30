# 배포

## 주소

| 항목 | 값 |
| --- | --- |
| 시리즈 | 여담 (https://yeodam.ai). 별사막과 같은 사업 |
| 프로덕션 | https://saju.yeodam.ai |
| `APP_BASE_URL` | 프로덕션 `https://saju.yeodam.ai`. 로컬 `.env.example`은 `http://localhost:3000` |
| 화면 브랜드 | 별사막, 마스코트 별사막 여울이 |
| 워커 이름 | `byeolsamak` (`wrangler.toml`). 손님에게 보이는 이름이 아니다 |

화면 앞쪽은 별사막과 여울이. 푸터에 yeodam.ai와 같은 사업자 정보와 ‘여담 시리즈’를 적는다.

byeolsamak.com은 프로덕션 주소가 아니다. 등록과 연결은 나중으로 미룬다. 연결할 때는 https://saju.yeodam.ai 로 리다이렉트만 한다. `APP_BASE_URL`이나 토스 리다이렉트에 넣지 않는다.

## 오리진과 CORS

API는 아직 `APP_BASE_URL`을 읽지 않고, CORS 헤더를 보내지 않는다. 페이지와 API는 https://saju.yeodam.ai 한 출처에 둔다.

출처가 갈라지면 `Origin`이 `APP_BASE_URL`과 같을 때만 허용한다. `*`는 쓰지 않는다. 허용 출처를 코드에 더 적지 않는다.

토스 성공·실패 URL, 초대장 링크, 절대 경로가 필요한 자리도 이 값만 쓴다.

## 결제 가맹

결제는 yeodam.ai의 기존 토스페이먼츠 가맹 계약을 쓴다. 가맹을 새로 신청하지 않는다. saju.yeodam.ai는 같은 도메인 가족이라 사이트 심사를 따로 받지 않는다. 토스에는 상품 범위에 별사막을 넣는 변경만 확인한다.

## Workers

`src/index.ts`가 엔트리다. `wrangler.toml`의 `APP_BASE_URL`은 프로덕션 주소다. `GEMINI_API_KEY`는 `npx wrangler secret put GEMINI_API_KEY`로 넣고, 파일에 적지 않는다. `READING_CACHE` KV가 없으면 그 isolate의 메모리 캐시만 남는다.
