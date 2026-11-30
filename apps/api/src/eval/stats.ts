/** Latency stats use every case, including failures. */
export function caseLatencies<T extends { latencyMs: number }>(results: T[]): number[] {
  return results.map((item) => item.latencyMs).sort((a, b) => a - b)
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))
  return sorted[index]
}
