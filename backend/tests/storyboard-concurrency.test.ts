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
      { shot_number: 1, duration: 10, description: '人物走进会议室，在桌旁坐下开始交谈。' },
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
    await (storyboardTools.saveStoryboards.execute as any)({ storyboards: [{ shot_number: 1, duration: 10, description: '人物走进会议室，在桌旁坐下开始交谈。' }] }, { requestContext: options.requestContext })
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
    await (storyboardTools.saveStoryboards.execute as any)({ storyboards: [{ shot_number: 1, duration: 10, description: '人物走进会议室，在桌旁坐下开始交谈。' }] }, { requestContext: options.requestContext })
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
test('continues a failed draft without replacing its existing shots', async t => {
  const versions = await import('../src/services/creative-versions.js')
  sqlite.prepare("UPDATE episodes SET script_content = '人物在屋内相遇并交谈' WHERE id = 1").run()
  const old = versions.createDraft(1, 'storyboard')
  versions.writeStoryboardDraft(old, 1, [{ shot_number: 1, description: '已经保存的第一段完整分镜描述。' }], true)
  versions.writeStoryboardDraft(old, 1, [{ shot_number: 2, description: '已经保存的第二段完整分镜描述。' }], true)
  assert.equal(versions.storyboardDraftCount(old), 2)
  versions.finishDraft(old, false)
  const fake = { stream: async (messages: any, options: any) => ({ getFullOutput: async () => {
    assert.match(messages[0].content, /从第 3 号/)
    const context = { requestContext: options.requestContext }
    const content = await (storyboardTools.readStoryboardContext.execute as any)({}, context)
    assert.equal(content.continuation_storyboards.length, 2)
    await (storyboardTools.saveStoryboards.execute as any)({ replace_existing: true, storyboards: [{ shot_number: 3, duration: 10, description: '第三段镜头画面包含人物行动和表情。' }] }, context)
    return { text:'完成', finishReason:'stop', toolCalls:[], toolResults:[] }
  } }) }
  t.mock.method(mastra, 'getAgent', () => fake as any)
  const response = await app.request('/agent/storyboard_breaker/chat', {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message:'test',drama_id:1,episode_id:1,preview:true,resume_draft_id:old})})
  assert.equal(response.status, 200)
  const result = (await response.json() as any).data
  assert.equal(versions.storyboardDraftCount(result.draft_id), 3)
  assert.equal((sqlite.prepare('SELECT state FROM creative_versions WHERE id=?').get(old) as any).state, 'failed')
})
test('shows an orphaned generating draft as interrupted, and rejects stale continuations', async () => {
  const versions = await import('../src/services/creative-versions.js')
  const source = versions.createDraft(2, 'storyboard')
  versions.writeStoryboardDraft(source, 2, [{ shot_number:1, description:'已经保存的镜头画面描述内容。' }], true)
  const status = await app.request('/agent/storyboard_breaker/status?episode_id=2')
  const data = (await status.json() as any).data
  assert.equal(data.active, false)
  assert.equal(data.draft.state, 'interrupted')
  assert.equal(data.draft.count, 1)
  sqlite.prepare("UPDATE episodes SET script_content = '剧本已改动' WHERE id=2").run()
  const response = await app.request('/agent/storyboard_breaker/chat', {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message:'test',drama_id:1,episode_id:2,preview:true,resume_draft_id:source})})
  assert.equal(response.status,400)
  assert.match((await response.json() as any).message,/已变化/)
})
test('stopping an active breakdown keeps its saved draft and releases the lock', async t => {
  let entered!: () => void
  const started = new Promise<void>(resolve => { entered = resolve })
  const fake = { stream: async (_messages: any, options: any) => ({ getFullOutput: async () => {
    await (storyboardTools.saveStoryboards.execute as any)({ storyboards:[{ shot_number:1, duration:10, description:'镜头里的角色缓缓走到窗边停下脚步。' }] }, { requestContext:options.requestContext })
    entered()
    return await new Promise(() => {})
  } }) }
  t.mock.method(mastra, 'getAgent', () => fake as any)
  const request = app.request('/agent/storyboard_breaker/chat', {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message:'test',drama_id:1,episode_id:1,preview:true})})
  await started
  const stopped = await app.request('/agent/storyboard_breaker/cancel', {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({episode_id:1})})
  assert.equal(stopped.status,200)
  const result = await request
  assert.equal(result.status,400)
  assert.match((await result.json() as any).message,/已停止分镜生成/)
  const status = (await (await app.request('/agent/storyboard_breaker/status?episode_id=1')).json() as any).data
  assert.equal(status.active,false)
  assert.equal(status.draft.state,'failed')
  assert.equal(status.draft.count,1)
})
test('30-second drafts preserve the chosen limit through continuation; 15-second drafts reject long shots', async t => {
  const versions = await import('../src/services/creative-versions.js')
  let seenMax = 0
  const fake = { stream: async (_messages: any, options: any) => ({ getFullOutput: async () => {
    seenMax = options.requestContext.get('storyboardMaxDuration')
    await (storyboardTools.saveStoryboards.execute as any)({ storyboards:[{ shot_number:1, duration:25, description:'镜头中的人物走向窗边并平静地说话。' }] }, { requestContext:options.requestContext })
    return { finishReason:'stop', toolCalls:[], toolResults:[] }
  } }) }
  t.mock.method(mastra, 'getAgent', () => fake as any)
  const send = (max: number) => app.request('/agent/storyboard_breaker/chat', {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message:'test',drama_id:1,episode_id:1,preview:true,max_duration:max})})
  const invalid = await send(15)
  assert.equal(invalid.status,400)
  assert.match((await invalid.json() as any).message,/4 至 15/)
  const valid = await send(30)
  assert.equal(valid.status,200)
  assert.equal(seenMax,30)
  const draftId = (await valid.json() as any).data.draft_id
  const stored = sqlite.prepare('SELECT payload FROM creative_versions WHERE id=?').get(draftId) as any
  assert.equal(JSON.parse(stored.payload).max_duration,30)
  const interrupted = versions.createDraft(1,'storyboard',30)
  versions.writeStoryboardDraft(interrupted,1,[{shot_number:1,duration:25,description:'第一段已经保存的镜头画面内容。'}],true)
  versions.finishDraft(interrupted,false)
  assert.equal(versions.createStoryboardContinuation(1,interrupted).maxDuration,30)
})
test.after(async()=>{ await fs.rm(root,{recursive:true,force:true}) })
