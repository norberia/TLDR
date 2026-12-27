import test from 'node:test'
import assert from 'node:assert/strict'
import { completePosts } from '../extension/x-api.js'

test('X API only follows a single unambiguous self-reply chain', async (t) => {
  const first = { author: 'river', id: '900', thread: true, text: '故事太长了，下半截放在评论里' }
  const item = (id, parent, author_id = '5') => ({
    id,
    author_id,
    conversation_id: '900',
    text: '作者公开回复' + id,
    referenced_tweets: [{ type: 'replied_to', id: parent }],
  })
  let replies = [item('901', '900'), item('902', '901'), item('903', '900', 'another')]
  const mock = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url.origin, 'https://api.x.com')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    assert.equal(init.headers.Authorization, 'Bearer fixture')
    const data = url.pathname.endsWith('/recent') ? replies : item('900', null)
    return Response.json({ data })
  })
  assert.deepEqual(await completePosts([first], ''), [first])
  assert.equal(mock.mock.callCount(), 0)
  const chain = await completePosts([first], 'fixture')
  assert.deepEqual(
    chain.map((p) => p.id),
    ['900', '901', '902'],
  )
  replies.push(item('904', '900'))
  assert.deepEqual(await completePosts([first], 'fixture'), [first])
  assert.equal(mock.mock.callCount(), 4)
})
