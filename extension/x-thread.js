// Shared by X's content script and the service worker. A thread needs more
// evidence than two consecutive posts by the same account.
globalThis.xThread = (() => {
  // Preserve the payoff of a long thread even if the middle exceeds the model budget.
  function excerpt(text) {
    return text.length <= 6000 ? text : text.slice(0, 3000) + '\n[…中间省略…]\n' + text.slice(-2980)
  }

  function part(text) {
    const m = text.match(
      /(?:^|[\s（(【\[])(?:part\s+)?(\d{1,2})\s*(?:[/／]|\s+of\s+)(\d{1,2}|[nN?])(?=$|[\s）)】\].,:：，。])/iu,
    )
    if (!m) {
      const open = text.match(/^(\d{1,2})[\/／](?=\s|$)/u)
      return open && Number(open[1]) ? { index: Number(open[1]), total: null } : null
    }
    if (m.index > 12 && m.index + m[0].length < text.trimEnd().length - 6) return null
    const index = Number(m[1])
    const total = Number(m[2]) || null
    if (!index || (total && (total < 2 || index > total))) return null
    return { index, total }
  }

  function threadHint(text) {
    return (
      part(text)?.index === 1 ||
      /🧵|\b(?:a thread|thread below|continued (?:in|below)|(?:more|rest|answer|ending|story) in (?:the )?(?:replies|comments)|see (?:the )?replies|part 1 of \d+)\b|(?:后续|下文|后文|详情|全文|答案|续集|下半(?:段|截|篇)|剩下|结局|结尾).{0,6}(?:评论|回复|下条|下方)|接下(?:条|篇)|下条继续|评论区见|评论区续|见评论区|评论区有(?:后续|答案)|放在评论里|串推|推文串/i.test(
        text,
      )
    )
  }

  function candidate(text) {
    const marker = part(text)
    if (marker && marker.index > 1) return false
    const cjk = /[\u3400-\u9fff]/.test(text)
    return (
      threadHint(text) ||
      (text.length >= 16 && /^(?:卧槽|我靠|震惊|万万没想到)/.test(text)) ||
      text.length >= (cjk ? 90 : 220) ||
      (text.length >= (cjk ? 32 : 80) &&
        /\n|卧槽|我靠|震惊|万万没想到|you won't believe|what happened next/i.test(text))
    )
  }

  function chain(root, following) {
    const first = part(root.text)
    const result = [root]
    if (first?.index !== 1 && !root.thread) return result
    for (const post of following) {
      if (!post || post.author !== root.author || result.length >= 12) break
      const next = part(post.text)
      if (next?.index !== result.length + 1 || (first?.total && next.total !== first.total)) break
      if (BigInt(post.id) <= BigInt(result.at(-1).id)) break
      result.push(post)
      if (post.truncated || next.index === next.total) break
    }
    return result
  }

  function incomplete(posts) {
    if (posts.some((p) => p.truncated)) return true
    const first = posts[0]
    const expected = part(first.text)?.total || part(posts.at(-1).text)?.total
    if (expected) return posts.length < expected
    return !!first.thread || threadHint(first.text)
  }

  return { part, threadHint, candidate, chain, incomplete, excerpt }
})()
