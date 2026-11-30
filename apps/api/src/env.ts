import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ROOT_ENV = fileURLToPath(new URL('../../../.env', import.meta.url))

/**
 * Load .env without overriding variables already set in the environment.
 * 작업 디렉터리(apps/api)의 .env를 먼저, 그다음 저장소 루트의 .env를 읽는다. 먼저 읽은 값이 남는다.
 */
export function loadDotEnv(paths: string[] = ['.env', ROOT_ENV]): void {
  for (const path of paths) loadFile(path)
}

function loadFile(path: string): void {
  if (!existsSync(path)) return
  const text = readFileSync(path, 'utf8')
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    if (process.env[key] === undefined) process.env[key] = value
  }
}
