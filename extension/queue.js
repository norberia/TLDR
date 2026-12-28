// A page has one queue. The site owns DOM discovery, freshness checks and
// rendering. Visibility, backoff and the ten request slots live here.
function createQueue(isCurrent, display) {
  const items = new Map()
  const visible = new Map()
  const waiting = new Set()
  let priority = null
  let active = 0

  function leave(element) {
    clearTimeout(items.get(element)?.timer)
    visible.delete(element)
    waiting.delete(element)
    if (priority === element) priority = null
  }

  const observer = new IntersectionObserver((records) => {
    for (const { target, isIntersecting } of records) {
      if (!isIntersecting) leave(target)
      else if (items.has(target)) {
        visible.set(target, items.get(target))
        schedule(target)
      }
    }
  })

  function unwatch(element) {
    observer.unobserve(element)
    leave(element)
  }

  function schedule(element) {
    const item = visible.get(element)
    if (!item || item.started || waiting.has(element) || document.hidden) return
    clearTimeout(item.timer)
    const delay = Math.max(priority === element ? 0 : 350, (item.retryAt || 0) - Date.now())
    item.timer = setTimeout(
      () => {
        if (visible.get(element) !== item) return
        waiting.add(element)
        drain()
      },
      Math.min(delay, 2147483647),
    )
  }

  async function run(element, item) {
    item.started = true
    active++
    try {
      const result = await chrome.runtime.sendMessage(item.request).catch(() => null)
      if (
        !result ||
        items.get(element) !== item ||
        !element.isConnected ||
        !isCurrent(element, item)
      )
        return
      if (result.title) return display(element, item, result)
      if (!result.retryAt && !result.deferred) return
      // Waiting for a rate limit or an offscreen frame isn't a failed attempt.
      if (result.attempted && item.retried) return
      if (result.attempted) item.retried = true
      item.retryAt = result.retryAt
      item.started = false
      schedule(element)
    } finally {
      // Keep the original for undo, but stop tracking finished items on scroll.
      if (item.started && items.get(element) === item) unwatch(element)
      active--
      drain()
    }
  }

  function drain() {
    while (!document.hidden && active < 10 && waiting.size) {
      const element = waiting.has(priority) ? priority : waiting.values().next().value
      waiting.delete(element)
      const item = visible.get(element)
      if (item && !item.started && element.isConnected && isCurrent(element, item))
        run(element, item)
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    for (const element of visible.keys()) schedule(element)
    drain()
  })

  return {
    items,
    visible,
    get priority() {
      return items.get(priority)
    },
    prioritize(element) {
      const item = items.get(element)
      if (!item || item.undo) return
      priority = element
      schedule(element)
    },
    add(element, item) {
      items.set(element, item)
      observer.observe(element)
    },
    remove(element) {
      unwatch(element)
      items.get(element)?.undo?.()
      items.delete(element)
    },
  }
}
