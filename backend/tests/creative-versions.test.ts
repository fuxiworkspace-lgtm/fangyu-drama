import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RequestContext } from '@mastra/core/request-context'
process.env.SQLITE_PATH = ':memory:'
process.env.MYSQL_AUTO_IMPORT = 'false'
const { sqlite } = await import('../src/db/index.js')
const versions = await import('../src/services/creative-versions.js')
const { scriptTools } = await import('../src/agents/tools/script-tools.js')
const { storyboardTools } = await import('../src/agents/tools/storyboard-tools.js')
const ts = new Date().toISOString()
sqlite.prepare('INSERT INTO dramas (id,title,created_at,updated_at) VALUES (1,?,?,?)').run('测试', ts, ts)
sqlite.prepare('INSERT INTO episodes (id,drama_id,episode_number,title,content,script_content,created_at,updated_at) VALUES (1,1,1,?,?,?,?,?)').run('第一集','原文','原剧本',ts,ts)
const context = (draftId: number) => { const rc = new RequestContext(); rc.set('episodeId',1);rc.set('dramaId',1);rc.set('draftId',draftId);return {requestContext:rc} }
const script = () => (sqlite.prepare('SELECT script_content FROM episodes WHERE id=1').get() as any).script_content

test('script previews do not overwrite; adoption and restoration keep history', async () => {
  const id = versions.createDraft(1,'script')
  await scriptTools.saveScript.execute!({content:'新的完整剧本'}, context(id))
  assert.equal(script(),'原剧本')
  assert.equal(versions.finishDraft(id,true),true)
  versions.applyVersion(id,1)
  assert.equal(script(),'新的完整剧本')
  const history = versions.listVersions(1,'script').find(v => v.state === 'history')!
  versions.applyVersion(history.id,1)
  assert.equal(script(),'原剧本')
  assert.ok(versions.listVersions(1,'script').some(v => v.state === 'history' && v.payload.script_content === '新的完整剧本'))
})
test('failed and stale drafts never overwrite existing content', async () => {
  const failed = versions.createDraft(1,'script')
  await scriptTools.saveScript.execute!({content:'不完整内容'}, context(failed))
  assert.equal(versions.finishDraft(failed,false),false)
  assert.throws(() => versions.applyVersion(failed,1))
  const id = versions.createDraft(1,'script')
  await scriptTools.saveScript.execute!({content:'草稿'}, context(id))
  versions.finishDraft(id,true)
  sqlite.prepare("UPDATE episodes SET script_content='用户的新修改' WHERE id=1").run()
  assert.throws(() => versions.applyVersion(id,1), /发生变化/)
  assert.equal(script(),'用户的新修改')
})
test('manual script saves retain the previous version and skip duplicate snapshots', () => {
  const before = versions.listVersions(1,'script').filter(v => v.state === 'history').length
  versions.updateEpisodeWithScriptHistory(1,{script_content:'手动编辑剧本'})
  assert.equal(script(),'手动编辑剧本')
  assert.equal(versions.listVersions(1,'script').filter(v => v.state === 'history').length,before + 1)
  versions.updateEpisodeWithScriptHistory(1,{script_content:'手动编辑剧本'})
  assert.equal(versions.listVersions(1,'script').filter(v => v.state === 'history').length,before + 1)
})
test('storyboard batches stay in preview and preserve IDs, media, and links on restore', async () => {
  sqlite.prepare('INSERT INTO characters (id,drama_id,name,created_at,updated_at) VALUES (1,1,?,?,?)').run('角色',ts,ts)
  sqlite.prepare('INSERT INTO storyboards (id,episode_id,storyboard_number,description,video_url,created_at,updated_at) VALUES (1,1,1,?,?,?,?)').run('原分镜有足够长的画面描述','old-video.mp4',ts,ts)
  sqlite.prepare('INSERT INTO storyboard_characters (storyboard_id,character_id) VALUES (1,1)').run()
  const id = versions.createDraft(1,'storyboard')
  await storyboardTools.saveStoryboards.execute!({replace_existing:true,storyboards:[{shot_number:1,description:'镜头中角色缓缓走向窗边并停下脚步',character_ids:[1]}]},context(id))
  assert.equal((sqlite.prepare('SELECT description FROM storyboards WHERE id=1').get() as any).description,'原分镜有足够长的画面描述')
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM episode_characters').get().n,0)
  versions.finishDraft(id,true); versions.applyVersion(id,1)
  assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM episode_characters').get() as any).n,1)
  assert.equal((sqlite.prepare('SELECT description FROM storyboards WHERE episode_id=1').get() as any).description,'镜头中角色缓缓走向窗边并停下脚步')
  const history = versions.listVersions(1,'storyboard').find(v => v.state === 'history')!
  versions.applyVersion(history.id,1)
  const restored = sqlite.prepare('SELECT id, video_url FROM storyboards WHERE episode_id=1').get() as any
  assert.deepEqual(restored,{id:1,video_url:'old-video.mp4'})
  assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM storyboard_characters WHERE storyboard_id=1').get() as any).n,1)
})
test('a storyboard version cannot replace shots while a video task is processing', () => {
  const draft = versions.createDraft(1,'storyboard')
  versions.writeStoryboardDraft(draft,1,[{shot_number:1,description:'新的有效分镜画面内容应保持完整'}],true)
  versions.finishDraft(draft,true)
  sqlite.prepare("INSERT INTO sys_task (type, storyboard_id, status, created_at, updated_at) VALUES ('video', 1, 'processing', ?, ?)").run(ts,ts)
  assert.throws(() => versions.applyVersion(draft,1), /进行中的生成任务/)
  assert.equal((sqlite.prepare('SELECT video_url FROM storyboards WHERE id=1').get() as any).video_url,'old-video.mp4')
})
test('preview cannot use update_storyboard to mutate the live version', async () => {
  const draft = versions.createDraft(1,'storyboard')
  await assert.rejects(() => storyboardTools.updateStoryboard.execute!({storyboard_id:1,description:'不应写入的修改'},context(draft)) as Promise<any>, /不能修改正式分镜/)
  assert.equal((sqlite.prepare('SELECT description FROM storyboards WHERE id=1').get() as any).description,'原分镜有足够长的画面描述')
})

test('previously applied and explicitly selected incomplete scripts can be used again with history preserved', () => {
  const old = versions.createDraft(1, 'script')
  versions.writeScriptDraft(old, 1, '保存的旧草稿')
  versions.finishDraft(old, true)
  versions.applyVersion(old, 1)
  versions.updateEpisodeWithScriptHistory(1, { script_content:'当前版本' })
  versions.applyVersion(old, 1, { allowChangedBaseline:true })
  assert.equal(script(), '保存的旧草稿')
  const failed = versions.createDraft(1, 'script')
  versions.writeScriptDraft(failed, 1, '中途保存的草稿')
  versions.finishDraft(failed, false)
  assert.throws(() => versions.applyVersion(failed, 1))
  versions.applyVersion(failed, 1, { allowIncomplete:true, allowChangedBaseline:true })
  assert.equal(script(), '中途保存的草稿')
  assert.ok(versions.listVersions(1, 'script').some(v => v.state === 'history' && v.payload.script_content === '保存的旧草稿'))
})

test('cannot replace storyboards during a live breakdown; interrupted draft requires explicit approval', async () => {
  const { activeStoryboardEpisodes } = await import('../src/services/storyboard-active.js')
  sqlite.prepare("UPDATE sys_task SET status='completed' WHERE status='processing'").run()
  const id = versions.createDraft(1, 'storyboard')
  versions.writeStoryboardDraft(id, 1, [{ shot_number:1,description:'中断但保存了的分镜画面内容。' }], true)
  activeStoryboardEpisodes.add('1')
  assert.throws(() => versions.applyVersion(id, 1, { allowIncomplete:true }), /正在生成分镜/)
  activeStoryboardEpisodes.delete('1')
  assert.throws(() => versions.applyVersion(id, 1), /不可采用/)
  versions.applyVersion(id, 1, { allowIncomplete:true, allowChangedBaseline:true })
  assert.equal((sqlite.prepare('SELECT description FROM storyboards WHERE episode_id=1').get() as any).description, '中断但保存了的分镜画面内容。')
})
