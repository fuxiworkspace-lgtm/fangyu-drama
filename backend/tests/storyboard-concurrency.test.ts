import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Hono } from 'hono'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'storyboard-lock-'))
process.env.SQLITE_PATH = path.join(root, 'db.sqlite')
process.env.HUOBAO_DATA_DIR = root
process.env.MYSQL_AUTO_IMPORT = 'false'
const { mastra } = await import('../src/mastra/index.ts')
const { default: route } = await import('../src/routes/agent.ts')
const { sqlite } = await import('../src/db/index.ts')
const { storyboardTools } = await import('../src/agents/tools/storyboard-tools.ts')
const app = new Hono().route('/agent', route)
const stamp = new Date().toISOString()
sqlite.prepare('INSERT INTO dramas (id,title,created_at,updated_at) VALUES (1,?,?,?)').run('test',stamp,stamp)
for (const id of [1,2]) sqlite.prepare('INSERT INTO episodes (id,drama_id,episode_number,title,created_at,updated_at) VALUES (?,1,?,?,?,?)').run(id,id,'test',stamp,stamp)

function request(episode: number) { return app.request('/agent/storyboard_breaker/chat', {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message:'test',drama_id:1,episode_id:episode})}) }
test('prevents same episode concurrent breakdown and releases lock after completion', async t => {
  sqlite.prepare("INSERT INTO storyboards (episode_id, storyboard_number, created_at, updated_at) VALUES (1, 1, 'test', 'test')").run()
  let release!: () => void
  let started!: () => void
  const pending = new Promise<void>(r => { release = r })
  const entered = new Promise<void>(r => { started = r })
  const fake = { stream: async () => ({getFullOutput: async () => { started(); await pending; return { text:'done', toolCalls:[], toolResults:[] } }}) }
  t.mock.method(mastra, 'getAgent', () => fake as any)
  const first = request(1)
  await entered
  const duplicate = await request(1)
  assert.equal(duplicate.status,400)
  assert.match((await duplicate.json() as any).message,/正在运行/)
  const other = request(2)
  release()
  // 模拟 Agent 不保存分镜时应明确报错，但锁仍须释放。
  assert.equal((await first).status,400)
  assert.equal((await other).status,400)
  const again = await request(1)
  assert.equal(again.status,400)
  assert.match((await again.json() as any).message,/本次没有保存任何分镜/)
  assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM storyboards WHERE episode_id = 1').get() as any).n, 1)
})
test('streaming preview saves a draft without replacing existing storyboards', async t => {
  const fake = { stream: async (_messages: any, options: any) => ({ getFullOutput: async () => {
    await (storyboardTools.saveStoryboards.execute as any)({ replace_existing: true, storyboards: [
      { shot_number: 1, description: '人物走进会议室，在桌旁坐下开始交谈。' },
    ] }, { requestContext: options.requestContext })
    return { text: '完成', finishReason: 'stop', toolCalls: [], toolResults: [] }
  } }) }
  t.mock.method(mastra, 'getAgent', () => fake as any)
  const response = await app.request('/agent/storyboard_breaker/chat', {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({message:'test', drama_id:1, episode_id:1, preview:true})})
  assert.equal(response.status, 200)
  const data = (await response.json() as any).data
  assert.equal((sqlite.prepare('SELECT state FROM creative_versions WHERE id = ?').get(data.draft_id) as any).state, 'draft')
  assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM storyboards WHERE episode_id = 1').get() as any).n, 1)
})
test('transient provider errors retry an empty preview once', async t => {
  let attempts = 0
  const fake = { stream: async (_messages: any, options: any) => ({ getFullOutput: async () => {
    if (++attempts === 1) throw Object.assign(new Error('unavailable'), { statusCode: 503 })
    await (storyboardTools.saveStoryboards.execute as any)({ storyboards: [{ shot_number: 1, description: '人物走进会议室，在桌旁坐下开始交谈。' }] }, { requestContext: options.requestContext })
    return { text: '完成', finishReason: 'stop', toolCalls: [], toolResults: [] }
  } }) }
  t.mock.method(mastra, 'getAgent', () => fake as any)
  const response = await app.request('/agent/storyboard_breaker/chat', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({message:'test', drama_id:1, episode_id:1, preview:true}) })
  assert.equal(response.status, 200)
  assert.equal(attempts, 2)
})
test('partial preview is retained for inspection and is not retried', async t => {
  let attempts = 0
  const fake = { stream: async (_messages: any, options: any) => ({ getFullOutput: async () => {
    attempts++
    await (storyboardTools.saveStoryboards.execute as any)({ storyboards: [{ shot_number: 1, description: '人物走进会议室，在桌旁坐下开始交谈。' }] }, { requestContext: options.requestContext })
    throw Object.assign(new Error('unavailable'), { statusCode: 503 })
  } }) }
  t.mock.method(mastra, 'getAgent', () => fake as any)
  const response = await app.request('/agent/storyboard_breaker/chat', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({message:'test', drama_id:1, episode_id:1, preview:true}) })
  assert.equal(response.status, 400)
  assert.match((await response.json() as any).message, /已保留 1 个未完成分镜/)
  assert.equal(attempts, 1)
  const draft = sqlite.prepare("SELECT state, payload FROM creative_versions WHERE episode_id=1 ORDER BY id DESC LIMIT 1").get() as any
  assert.equal(draft.state, 'failed')
  assert.equal(JSON.parse(draft.payload).shots.length, 1)
})
test.after(async()=>{ await fs.rm(root,{recursive:true,force:true}) })
