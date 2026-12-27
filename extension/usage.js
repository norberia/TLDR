// Only keep the current local calendar day's counters, never request content.
export function dayKey(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-')
}

function count(value) {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return Number.isSafeInteger(n) && n >= 0 ? n : null
}

export function totalTokens(usage) {
  const total = count(usage?.total_tokens)
  if (total !== null) return total
  const input = count(usage?.prompt_tokens ?? usage?.input_tokens)
  const output = count(usage?.completion_tokens ?? usage?.output_tokens)
  return input !== null && output !== null ? count(input + output) : null
}

export function today(saved, day = dayKey()) {
  return saved?.day === day ? saved : { day, tokens: 0, reported: 0, missing: 0 }
}

export function formatMillions(tokens) {
  // Preserve small requests without displaying a misleading rounded zero.
  return (tokens / 1_000_000).toFixed(6).replace(/(\.\d{3}\d*?)0+$/, '$1') + ' M'
}

export async function recordUsage(usage) {
  const total = totalTokens(usage)
  // The background worker and settings page both make requests. Serialize
  // updates across extension contexts, including concurrent connection tests.
  await navigator.locks.request('tldr-daily-usage', async () => {
    const local = chrome.storage.local
    const stats = today((await local.get('dailyUsage')).dailyUsage)
    if (total === null) stats.missing++
    else {
      stats.tokens += total
      stats.reported++
    }
    await local.set({ dailyUsage: stats })
  })
}
