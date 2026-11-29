import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'

process.env.SQLITE_PATH = ':memory:'
process.env.MYSQL_AUTO_IMPORT = 'false'
const { sqlite } = await import('../src/db/index.js')
const { default: episodes } = await import('../src/routes/episodes.js')
const { default: dramas } = await import('../src/routes/dramas.js')
const app = new Hono().route('/episodes', episodes).route('/dramas', dramas)
const ts = new Date().toISOString()
sqlite.prepare('INSERT INTO dramas (id,title,created_at,updated_at) VALUES (1,?,?,?)').run('测试', ts, ts)
sqlite.prepare('INSERT INTO episodes (id,drama_id,episode_number,title,content,created_at,updated_at) VALUES (1,1,1,?,?,?,?)').run('第一集', '原始内容', ts, ts)

test('episode notes persist separately from source and are returned with the episode', async () => {
  const response = await app.request('/episodes/1', { method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify({ script_note:'对白自然，突出情绪' }) })
  assert.equal(response.status, 200)
  const detail = await app.request('/dramas/1')
  const data = (await detail.json() as any).data
  assert.equal(data.episodes[0].script_note, '对白自然，突出情绪')
  assert.equal(data.episodes[0].content, '原始内容')
  const invalid = await app.request('/episodes/1', { method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify({ script_note:42 }) })
  assert.equal(invalid.status, 400)
})
