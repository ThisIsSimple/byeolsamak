/**
 * theme.byeolsamak.com/json 으로 내는 OpenAPI 3.1 문서. 외부 연동 쪽 에이전트에게 그대로 넘길 수 있게
 * 요청·응답 스키마(contracts의 zod에서 만든다)와 실측 예시, 길이·지연·비용 숫자를 한 파일에 담는다.
 */
import { z } from 'zod'
import {
  compatibilityBodySchema, dailyBodySchema, dailyReadingResponseSchema, errorResponseSchema, glossaryResponseSchema,
  healthResponseSchema, manseBodySchema, manseResponseSchema, personasResponseSchema, readingBodySchema,
  readingResponseSchema, themesResponseSchema, todayFortuneBodySchema, todayFortuneResponseSchema,
  todayScoreBodySchema, todayScoreResponseSchema,
} from '@byeolsamak/contracts'
import { THEME_IDS, THEMES } from '../api/src/reading/themes.js'
import type { Measured } from './src/catalog.js'

export type { Measured }

type Json = Record<string, unknown>

/** zod(v3) → JSON Schema. contracts가 쓰는 꼴만 다룬다. */
export function toJsonSchema(schema: z.ZodTypeAny): Json {
  const out = convert(schema)
  return schema.description ? { description: schema.description, ...out } : out
}
function convert(schema: z.ZodTypeAny): Json {
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodReadonly) return toJsonSchema(schema._def.innerType)
  if (schema instanceof z.ZodBranded) return toJsonSchema(schema._def.type)
  if (schema instanceof z.ZodNullable) return { anyOf: [toJsonSchema(schema.unwrap()), { type: 'null' }] }
  if (schema instanceof z.ZodDefault) return { ...toJsonSchema(schema._def.innerType), default: schema._def.defaultValue() }
  if (schema instanceof z.ZodCatch) return toJsonSchema(schema._def.innerType)
  if (schema instanceof z.ZodEffects) return toJsonSchema(schema._def.schema)
  if (schema instanceof z.ZodPipeline) return toJsonSchema(schema._def.in)
  if (schema instanceof z.ZodLazy) return toJsonSchema(schema._def.getter())
  if (schema instanceof z.ZodObject) {
    const shape = schema.shape as Record<string, z.ZodTypeAny>
    const required = Object.entries(shape).filter(([, field]) => !field.isOptional()).map(([key]) => key)
    return {
      type: 'object',
      properties: Object.fromEntries(Object.entries(shape).map(([key, field]) => [key, toJsonSchema(field)])),
      ...(required.length ? { required } : {}),
    }
  }
  if (schema instanceof z.ZodString) {
    const out: Json = { type: 'string' }
    for (const check of schema._def.checks) {
      if (check.kind === 'min') out.minLength = check.value
      else if (check.kind === 'max') out.maxLength = check.value
      else if (check.kind === 'length') out.minLength = out.maxLength = check.value
      else if (check.kind === 'regex') out.pattern = check.regex.source
    }
    return out
  }
  if (schema instanceof z.ZodNumber) {
    const out: Json = { type: schema._def.checks.some((check) => check.kind === 'int') ? 'integer' : 'number' }
    for (const check of schema._def.checks) {
      if (check.kind === 'min') out[check.inclusive ? 'minimum' : 'exclusiveMinimum'] = check.value
      else if (check.kind === 'max') out[check.inclusive ? 'maximum' : 'exclusiveMaximum'] = check.value
    }
    return out
  }
  if (schema instanceof z.ZodBoolean) return { type: 'boolean' }
  if (schema instanceof z.ZodNull) return { type: 'null' }
  if (schema instanceof z.ZodLiteral) return { const: schema._def.value }
  if (schema instanceof z.ZodEnum) return { type: 'string', enum: [...schema.options] }
  if (schema instanceof z.ZodArray) {
    const out: Json = { type: 'array', items: toJsonSchema(schema.element) }
    if (schema._def.exactLength) out.minItems = out.maxItems = schema._def.exactLength.value
    if (schema._def.minLength) out.minItems = schema._def.minLength.value
    if (schema._def.maxLength) out.maxItems = schema._def.maxLength.value
    return out
  }
  if (schema instanceof z.ZodTuple) return { type: 'array', prefixItems: schema.items.map((item: z.ZodTypeAny) => toJsonSchema(item)) }
  if (schema instanceof z.ZodUnion || schema instanceof z.ZodDiscriminatedUnion) {
    return { anyOf: [...schema.options].map((option: z.ZodTypeAny) => toJsonSchema(option)) }
  }
  if (schema instanceof z.ZodIntersection) return { allOf: [toJsonSchema(schema._def.left), toJsonSchema(schema._def.right)] }
  if (schema instanceof z.ZodRecord) return { type: 'object', additionalProperties: toJsonSchema(schema._def.valueType) }
  return {}
}

/** 도감이 실측(또는 mock)으로 만든 예시 하나. */
export interface SpecExample {
  path: string
  /** 같은 경로 안에서의 이름(예: natal-full). */
  key: string
  summary: string
  input: unknown
  response: unknown
  measured: Measured
}

const describe = (m: Measured) =>
  [
    m.source === 'gemini' ? `Gemini 실측(${m.model ?? ''}, ${m.recordedAt ? new Date(m.recordedAt).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }) : ''})` : m.source === 'engine' ? '엔진 계산(모델 없음)' : 'mock 예시(실측 아님)',
    m.chars !== undefined ? `손님이 읽는 글자 ${m.chars.toLocaleString('en-US')}자` : '',
    m.wallMs !== undefined ? `응답까지 ${(m.wallMs / 1000).toFixed(1)}초` : '',
    m.estimatedKrw !== undefined && m.source === 'gemini' ? `모델 비용 약 ${Math.round(m.estimatedKrw)}원` : '',
    `응답 JSON ${(m.responseBytes / 1024).toFixed(1)}KB`,
  ].filter(Boolean).join(' · ')

/** lite면 응답 예시의 본문(value)을 빼고 길이·시간·비용(x-measured)만 남긴다. */
export function buildOpenApi(options: { examples: SpecExample[]; subject: unknown; builtAt: string; lite?: boolean }): Json {
  const component = (schema: z.ZodTypeAny) => toJsonSchema(schema)
  const schemas: Record<string, Json> = {
    ReadingBody: component(readingBodySchema),
    ReadingResponse: component(readingResponseSchema),
    CompatibilityBody: component(compatibilityBodySchema),
    DailyBody: component(dailyBodySchema),
    DailyReadingResponse: component(dailyReadingResponseSchema),
    TodayFortuneBody: component(todayFortuneBodySchema),
    TodayFortuneResponse: component(todayFortuneResponseSchema),
    TodayScoreBody: component(todayScoreBodySchema),
    TodayScoreResponse: component(todayScoreResponseSchema),
    ManseBody: component(manseBodySchema),
    ManseResponse: component(manseResponseSchema),
    GlossaryResponse: component(glossaryResponseSchema),
    HealthResponse: component(healthResponseSchema),
    ThemesResponse: component(themesResponseSchema),
    PersonasResponse: component(personasResponseSchema),
    ErrorResponse: component(errorResponseSchema),
    TokenResponse: {
      type: 'object',
      properties: { access_token: { type: 'string' }, token_type: { const: 'Bearer' }, expires_in: { type: 'integer', const: 3600 } },
      required: ['access_token', 'token_type', 'expires_in'],
    },
  }
  const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
  const examplesFor = (path: string, kind: 'request' | 'response') =>
    Object.fromEntries(
      options.examples
        .filter((example) => example.path === path)
        .map((example) => [
          example.key,
          {
            summary: example.summary,
            description: describe(example.measured),
            ...(kind === 'request' ? { value: example.input } : options.lite ? { externalValue: 'https://theme.byeolsamak.com/json' } : { value: example.response }),
            ...(kind === 'response' ? { 'x-measured': example.measured } : {}),
          },
        ]),
    )
  const errors = {
    '400': { description: '입력이 틀렸다(invalid_input, invalid_json, invalid_chart, unknown_persona). message는 고칠 곳을 말한다.', content: { 'application/json': { schema: ref('ErrorResponse') } } },
    '401': { description: '토큰이 없거나 만료됐다(missing_token, invalid_token). POST /v1/auth/token 으로 다시 받는다.', content: { 'application/json': { schema: ref('ErrorResponse') } } },
    '502': { description: '모델 응답이 검사를 두 번 통과하지 못했다(reading_invalid). 같은 요청을 다시 보내면 된다. 통과한 조각은 캐시에 남아 다음 호출이 빠르다.', content: { 'application/json': { schema: ref('ErrorResponse') } } },
    '504': { description: '45초 시한을 넘겼다(upstream_timeout). 다시 보내면 된다.', content: { 'application/json': { schema: ref('ErrorResponse') } } },
  }
  const post = (path: string, summary: string, description: string, body: string, response: string) => ({
    post: {
      summary,
      description,
      security: [{ bearer: [] }],
      requestBody: { required: true, content: { 'application/json': { schema: ref(body), examples: examplesFor(path, 'request') } } },
      responses: { '200': { description: '성공', content: { 'application/json': { schema: ref(response), examples: examplesFor(path, 'response') } } }, ...errors },
    },
  })
  const themeLines = THEME_IDS.map((id) => `- \`${id}\`: ${THEMES[id].title}${THEMES[id].approxChars ? ` (본편 약 ${THEMES[id].approxChars.toLocaleString('en-US')}자)` : ''}`).join('\n')

  const paths: Json = {
    '/v1/auth/token': {
      post: {
        summary: 'API 키로 1시간짜리 액세스 토큰을 받는다',
        description: '본문 `{"api_key": "bsk_live_…"}` 또는 `Authorization: Bearer <API 키>`. 받은 토큰을 다른 모든 경로에 `Authorization: Bearer <토큰>`으로 붙인다. 만료(3600초) 전에 다시 받는다.',
        security: [],
        requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', properties: { api_key: { type: 'string', pattern: '^bsk_live_' } } } } } },
        responses: { '200': { description: '토큰', content: { 'application/json': { schema: ref('TokenResponse') } } }, '401': errors['401'] },
      },
    },
    '/v1/health': { get: { summary: '살아 있는지와 기본 모델', security: [], responses: { '200': { description: '성공', content: { 'application/json': { schema: ref('HealthResponse') } } } } } },
    '/v1/themes': { get: { summary: '주제 목록과 가격', security: [{ bearer: [] }], responses: { '200': { description: '성공', content: { 'application/json': { schema: ref('ThemesResponse') } } } } } },
    '/v1/personas': { get: { summary: '이 클라이언트가 쓸 수 있는 캐릭터(말투)', security: [{ bearer: [] }], responses: { '200': { description: '성공', content: { 'application/json': { schema: ref('PersonasResponse') } } } } } },
    '/v1/readings/{theme}': {
      post: {
        ...post('/v1/readings/{theme}', '주제 풀이(본편·미리보기)', `주제:\n${themeLines}\n\n\`preview: true\`면 짧은 미리보기와 잠긴 본편의 차례(\`outline\`)를 준다. 본편은 조각을 동시에 불러 이어 붙인다. 시간은 미리보기 약 10초, 본편 약 15~25초. 클라이언트 시한은 60초 이상으로 둔다.`, 'ReadingBody', 'ReadingResponse').post,
        parameters: [{ name: 'theme', in: 'path', required: true, schema: { type: 'string', enum: [...THEME_IDS] } }],
      },
    },
    '/v1/readings/compatibility': post('/v1/readings/compatibility', '궁합', '두 사람(personA, personB)의 원국을 나란히 읽는다. 평균내지 않는다.', 'CompatibilityBody', 'ReadingResponse'),
    '/v1/readings/daily': post('/v1/readings/daily', '일일 풀이(한 줄 + 짧은 본문)', '생년월일과 기준 날짜(on)로 그날의 일진을 읽는다. line 60자, body 200자 안. 성별·시간·출생지는 선택이고 시간 대신 시진(hourBranch)을 받는다.', 'DailyBody', 'DailyReadingResponse'),
    '/v1/readings/today-fortune': post('/v1/readings/today-fortune', '오늘의 운세(그날 일정에 맞춘 풀이)', '생년월일, 기준 날짜, 그날의 일정(schedule)으로 오늘의 흐름과 해 볼 일을 쓴다.', 'TodayFortuneBody', 'TodayFortuneResponse'),
    '/v1/readings/today-score': post('/v1/readings/today-score', '오늘의 운세 점수(점수판)', '총운·영역·시간대 점수, 그제~모레 흐름, 행운 항목은 엔진이 계산하고 문장만 모델이 쓴다. `preview: true`면 모델을 부르지 않아 reading이 없고 즉시 온다.', 'TodayScoreBody', 'TodayScoreResponse'),
    '/v1/manse': post('/v1/manse', '만세력(모델 없음)', '원국, 지장간, 12운성, 12신살, 공망, 합충형파해, 신살, 오행·십성 비율, 신강신약, 대운·세운·월운. on은 세운·월운의 기준 날짜다. 100ms 안쪽으로 온다.', 'ManseBody', 'ManseResponse'),
    '/v1/glossary': {
      get: {
        summary: '용어 풀이(고정 글 114편)',
        description: '만세력 응답의 낱말(12운성, 신살, 십성, 관계 …)을 설명하는 고정 글. 키는 `${group}:${name}`. version이 바뀔 때만 다시 받으면 된다.',
        security: [{ bearer: [] }],
        responses: { '200': { description: '성공', content: { 'application/json': { schema: ref('GlossaryResponse'), examples: examplesFor('/v1/glossary', 'response') } } } },
      },
    },
  }

  return {
    openapi: '3.1.0',
    info: {
      title: '별사막 Reading API',
      version: options.builtAt.slice(0, 10),
      description: [
        '사주 계산과 한국어 풀이를 돌려주는 API. 기둥·오행·대운은 서버 엔진이 계산하고, 모델은 그 값을 인용해 문장만 쓴다.',
        '',
        '연동 순서: API 키 → `POST /v1/auth/token` → 응답의 access_token을 `Authorization: Bearer`로 붙여 호출. 키는 서버에만 두고 브라우저에 내보내지 않는다.',
        '스테이징 샌드박스(https://api-staging.byeolsamak.com)는 같은 계산에 모델 없는 문장 틀로 답하고 공개 데모 키를 받는다. 연동 시험은 거기서 한다.',
        '',
        '개인 정보: 받은 닉네임·성별·생년월일·시각·출생지를 저장하지도 응답에 되돌려 주지도 않는다(닉네임은 풀이 문장 안에서만 나온다). 요청을 가리키는 값은 서버가 만든 requestId뿐이다.',
        '응답 모양은 더하기만 한다(필드를 지우거나 뜻을 바꾸지 않는다). 모르는 필드는 무시하게 만든다.',
        '',
        '예시: 각 경로의 examples는 fixtures의 가상 페르소나로 이 API를 실제로 부른 응답이다. 길이·지연·토큰·비용은 example의 description과 `x-measured`에 있다. 같은 내용을 한 표로 보려면 `x-byeolsamak.measurements`.',
        options.lite
          ? '이 문서는 가벼운 판(/json/lite)이다. 응답 예시의 본문은 빼고 길이·지연·비용만 남겼다. 실제 응답 본문까지 보려면 https://theme.byeolsamak.com/json.'
          : '이 문서는 전체 판(/json)이다. 응답 예시 본문까지 들어 있다. 스키마와 숫자만 필요하면 https://theme.byeolsamak.com/json/lite.',
        '사람이 읽는 도감: https://theme.byeolsamak.com',
      ].join('\n'),
    },
    servers: [
      { url: 'https://api.byeolsamak.com', description: '프로덕션' },
      { url: 'https://api-staging.byeolsamak.com', description: '스테이징 샌드박스(모델 없음, 문장 틀)' },
    ],
    security: [{ bearer: [] }],
    paths,
    components: {
      schemas,
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer', description: 'POST /v1/auth/token 으로 받은 액세스 토큰(1시간)' } },
    },
    'x-byeolsamak': {
      builtAt: options.builtAt,
      subject: options.subject,
      measurements: options.examples.map((example) => ({ path: example.path, example: example.key, summary: example.summary, ...example.measured })),
    },
  }
}
