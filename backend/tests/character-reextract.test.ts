import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.SQLITE_PATH = ':memory:'
process.env.MYSQL_AUTO_IMPORT = 'false'
const { sqlite } = await import('../src/db/index.js')
const { mastra } = await import('../src/mastra/index.js')
const { extractTools } = await import('../src/agents/tools/extract-tools.js')
const { startExtraction, getExtractionStatus } = await import('../src/services/extraction.js')
const ts = new Date().toISOString()
sqlite.prepare('INSERT INTO dramas (id,title,created_at,updated_at) VALUES (1,?,?,?)').run('测试', ts, ts)
sqlite.prepare('INSERT INTO episodes (id,drama_id,episode_number,title,script_content,created_at,updated_at) VALUES (1,1,1,?,?,?,?)').run('第一集', '旧角色与新角色出场', ts, ts)
sqlite.prepare('INSERT INTO characters (id,drama_id,name,appearance,styling,locked_image_url,created_at,updated_at) VALUES (1,1,?,?,?,?,?,?)').run('旧角色', '已确认外貌', '已确认服装', 'static/images/locked.png', ts, ts)
sqlite.prepare('INSERT INTO episode_characters (episode_id,character_id,created_at) VALUES (1,1,?)').run(ts)

async function waitForTask() {
  for (let i = 0; i < 100; i++) {
    const task = getExtractionStatus(1).characters
    if (task && task.status !== 'running') return task
    await new Promise(resolve => setTimeout(resolve, 5))
  }
  throw new Error('提取测试超时')
}

test('re-extraction reads updated script, adds new characters and preserves existing design', async t => {
  const fake = { generate: async (messages: any, { requestContext }: any) => {
    assert.match(messages[0].content, /read_script_for_extraction/)
    const context = { requestContext }
    const script = await (extractTools.readScriptForExtraction.execute as any)({}, context)
    assert.equal(script.script, '旧角色与新角色出场')
    await (extractTools.saveDedupCharacters.execute as any)({ characters: [
      { name:'旧角色', appearance:'不应覆盖', styling:'不应覆盖' },
      { name:'新角色', appearance:'新角色外貌' },
    ] }, context)
    return { toolCalls: [] }
  } }
  t.mock.method(mastra, 'getAgent', () => fake as any)
  assert.equal(startExtraction(1, 1, 'characters'), true)
  assert.equal((await waitForTask()).status, 'done')
  const old = sqlite.prepare('SELECT appearance,styling,locked_image_url FROM characters WHERE id=1').get() as any
  assert.deepEqual(old, { appearance:'已确认外貌', styling:'已确认服装', locked_image_url:'static/images/locked.png' })
  assert.equal((sqlite.prepare('SELECT COUNT(*) n FROM episode_characters WHERE episode_id=1').get() as any).n, 2)
})

test('reports an error when a model stops without reading and saving', async t => {
  t.mock.method(mastra, 'getAgent', () => ({ generate: async () => ({ text:'完成' }) }) as any)
  assert.equal(startExtraction(1, 1, 'characters'), true)
  const task = await waitForTask()
  assert.equal(task.status, 'error')
  assert.match(task.error!, /没有读取最新剧本/)
})

test('separates a younger version from the existing adult and reuses equivalent age labels', async () => {
  const { RequestContext } = await import('@mastra/core/request-context')
  const rc = new RequestContext<any>(); rc.set('episodeId', 1); rc.set('dramaId', 1)
  const save = extractTools.saveDedupCharacters.execute as any
  await save({ characters: [{ name:'旧角色（少年）', appearance:'少年形象' }] }, { requestContext: rc })
  await save({ characters: [{ name:'少年旧角色', appearance:'不同的外貌' }] }, { requestContext: rc })
  const rows = sqlite.prepare("SELECT name, appearance FROM characters WHERE name LIKE '%旧角色%' ORDER BY id").all() as any[]
  assert.equal(rows.length, 2)
  assert.equal(rows[0].appearance, '已确认外貌')
  assert.equal(rows[1].appearance, '少年形象')
})
