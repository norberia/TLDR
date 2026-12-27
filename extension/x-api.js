import './x-thread.js'

// No access to X login cookies. Only an explicitly configured app bearer
// token is used, and only for an incomplete post or thread.
let blockedUntil = 0
export function resetXLimit() {
  blockedUntil = 0
}
async function request(path, params, token) {
  if (Date.now() < blockedUntil) return null
  const url = new URL('https://api.x.com/2/tweets/' + path)
  url.search = new URLSearchParams({
    'tweet.fields': 'author_id,conversation_id,referenced_tweets,note_tweet',
    ...params,
  })
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + token },
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
  })
  if ([401, 402, 403, 429].includes(response.status)) blockedUntil = Date.now() + 60000
  if (!response.ok) return null
  return (await response.json()).data
}

const fullText = (item) => item?.note_tweet?.text || item?.text || ''
export async function completePosts(posts, token) {
  if (!token || !xThread.incomplete(posts)) return posts
  const first = posts[0]
  let root
  try {
    root = await request(first.id, {}, token)
  } catch {
    return posts
  }
  if (root?.id !== first.id || !root.author_id || !fullText(root)) return posts
  // Keep local text if the API returned a shorter excerpt.
  const start = { ...first }
  if (root.note_tweet?.text || (first.truncated && fullText(root).length > first.text.length)) {
    start.text = fullText(root)
    start.truncated = !root.note_tweet?.text && /…\s*https:\/\/t\.co\/\S+$/.test(start.text)
  }
  const known = [start, ...posts.slice(1)]
  if (root.conversation_id !== root.id || !(start.thread || xThread.threadHint(start.text)))
    return known
  let replies
  try {
    replies = await request(
      'search/recent',
      {
        query: 'conversation_id:' + root.id + ' from:' + first.author + ' is:reply',
        max_results: '50',
      },
      token,
    )
  } catch {
    return known
  }
  if (!Array.isArray(replies)) return known
  const result = [start]
  const visited = new Set([root.id])
  while (result.length < 12) {
    const parent = result.at(-1).id
    const children = replies.filter(
      (post) =>
        post.author_id === root.author_id &&
        post.conversation_id === root.id &&
        !visited.has(post.id) &&
        fullText(post) &&
        post.referenced_tweets?.some((ref) => ref.type === 'replied_to' && ref.id === parent),
    )
    const ordinal = result.length + 1
    const expected = xThread.part(start.text)?.total
    if (expected && ordinal > expected) break
    const numbered = children.filter((p) => xThread.part(fullText(p))?.index === ordinal)
    const choices = numbered.length ? numbered : children
    if (choices.length !== 1) break
    const child = choices[0]
    const marker = xThread.part(fullText(child))
    if (
      marker &&
      (marker.index !== ordinal || (expected && marker.total && marker.total !== expected))
    )
      break
    if (known[ordinal - 1] && known[ordinal - 1].id !== child.id) return known
    visited.add(child.id)
    result.push({
      id: child.id,
      text: fullText(child),
      author: first.author,
      truncated: !child.note_tweet?.text && /…\s*https:\/\/t\.co\/\S+$/.test(fullText(child)),
    })
  }
  return result.length > known.length ||
    (result.length === known.length && known.some((p) => p.truncated))
    ? result
    : known
}
