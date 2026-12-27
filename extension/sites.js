// Shared by the isolated content script and the module service worker.
globalThis.articleURL = function (href) {
  let url
  try {
    url = new URL(href)
  } catch {
    return null
  }
  const { hostname, pathname } = url
  if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password)
    return null
  // Article IDs exceed Number.MAX_SAFE_INTEGER. Keep the original digits.
  if (hostname === 'baijiahao.baidu.com' && pathname === '/s') {
    const ids = url.searchParams.getAll('id')
    if (ids.length !== 1 || !/^\d{15,20}$/.test(ids[0])) return null
    return 'https://baijiahao.baidu.com/s?id=' + ids[0]
  }
  if (hostname === 'www.toutiao.com') {
    const match = pathname.match(/^\/article\/(\d{15,20})\/?$/)
    return match ? 'https://www.toutiao.com/article/' + match[1] + '/' : null
  }
  const allowed =
    (/^(news|finance|tech|sports|ent|mil|edu|k|cj|auto|travel|health)\.sina\.com\.cn$/.test(
      hostname,
    ) &&
      /\/doc-[\w-]+\.shtml$/.test(pathname)) ||
    (hostname === 'www.sohu.com' && /^\/a\/\d+_\d+\/?$/.test(pathname)) ||
    (hostname === 'www.163.com' &&
      /^\/(?:[\w-]+\/)?(?:article|detail)\/[\w-]+\.html$/.test(pathname))
  return allowed ? 'https://' + hostname + pathname : null
}
