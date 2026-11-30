/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Reading API 오리진. 예: https://api.saju.yeodam.ai. 비어 있으면 같은 출처. */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
