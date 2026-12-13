import type { Metrics, Usage } from './api'

// Only the most recent request describes context occupancy. Summing inputs
// counts the same history on every tool round-trip.
export function recordUsage(usage: Usage, metrics: Metrics) {
  if (!metrics.inputTokens && !metrics.outputTokens && !metrics.reasoningTokenCount) return
  usage.latest = metrics
  for (const key of [
    'inputTokens',
    'outputTokens',
    'cacheReadTokens',
    'cacheWriteTokens',
    'reasoningTokenCount',
    'cost',
  ] as const) {
    const n = metrics[key]
    if (n !== undefined && Number.isFinite(n)) usage.totals[key] = (usage.totals[key] ?? 0) + n
  }
}
