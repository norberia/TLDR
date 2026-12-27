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
