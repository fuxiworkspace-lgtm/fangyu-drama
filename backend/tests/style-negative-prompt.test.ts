import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

const temp = mkdtempSync(path.join(os.tmpdir(), 'fangyu-negative-'))
process.env.SQLITE_PATH = path.join(temp, 'test.sqlite')
process.env.HUOBAO_DATA_DIR = temp
process.env.MYSQL_AUTO_IMPORT = 'false'
const legacy = new Database(process.env.SQLITE_PATH)
legacy.exec(`CREATE TABLE style_presets (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, value TEXT NOT NULL UNIQUE, prompt TEXT NOT NULL, description TEXT, sort_order INTEGER DEFAULT 0, is_active INTEGER DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
INSERT INTO style_presets (name,value,prompt,created_at,updated_at) VALUES ('原有风格','legacy','原有提示词','2020','2020')`)
legacy.close()
const { sqlite } = await import('../src/db/index.js')
const { default: route } = await import('../src/routes/stylePresets.js')
const { getDramaNegativePrompt, withNegativePrompt } = await import('../src/services/style-preset.js')
const { generateImage, generateVideo } = await import('../src/services/generation.js')

test('existing presets survive the migration; negative text is saved, cleared and follows the selected project style', async () => {
  const old = sqlite.prepare("SELECT prompt, negative_prompt FROM style_presets WHERE value='legacy'").get() as any
  assert.deepEqual(old, { prompt: '原有提示词', negative_prompt: null })
  const make = await route.request('/', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ name:'测试', value:'test-negative', prompt:'3D', negative_prompt:' 模糊、水印 ' }) })
  assert.equal(make.status,201)
  const preset = (await make.json() as any).data
  assert.equal(preset.negative_prompt, '模糊、水印')
  const ts = new Date().toISOString()
  sqlite.prepare('INSERT INTO dramas (id,title,style,created_at,updated_at) VALUES (1,?,?,?,?)').run('测试','test-negative',ts,ts)
  assert.equal(await getDramaNegativePrompt(1),'模糊、水印')
  assert.equal(withNegativePrompt('画面',''), '画面')
  const put = await route.request(`/${preset.id}`, { method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify({negative_prompt:'变形'}) })
  assert.equal(put.status,200)
  assert.equal(await getDramaNegativePrompt(1),'变形')
  await route.request(`/${preset.id}`, { method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify({negative_prompt:''}) })
  assert.equal(await getDramaNegativePrompt(1),'')
  await route.request(`/${preset.id}`, { method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify({negative_prompt:'模糊、水印'}) })
})

test('image and video requests include the saved avoidance text; unrelated projects do not', async () => {
  const ts = new Date().toISOString()
  sqlite.prepare('INSERT INTO episodes (id,drama_id,episode_number,title,created_at,updated_at) VALUES (1,1,1,?,?,?)').run('测试集',ts,ts)
  sqlite.prepare('INSERT INTO storyboards (id,episode_id,storyboard_number,created_at,updated_at) VALUES (1,1,1,?,?)').run(ts,ts)
  for (const [type, provider, model] of [['image','openai','gpt-image-2'],['video','volcengine','doubao-seedance-2-0-mini-260615']]) {
    sqlite.prepare('INSERT INTO ai_service_configs (service_type,provider,name,base_url,api_key,model,is_active,created_at,updated_at) VALUES (?,?,?,?,?,?,1,?,?)').run(type,provider,type,'https://example.invalid','fake-key',JSON.stringify([model]),ts,ts)
  }
  const requests: any[] = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async (_url: any, init: any) => { requests.push(JSON.parse(init.body)); return new Response('{"error":"mock"}', { status:400, headers:{'content-type':'application/json'} }) }) as any
  try {
    const imageId = await generateImage({dramaId:1,prompt:'图片内容'})
    const videoId = await generateVideo({storyboardId:1,prompt:'视频内容'})
    const otherId = await generateImage({prompt:'无项目图片'})
    for (let i=0; i<100 && requests.length<3; i++) await new Promise(r => setTimeout(r,10))
    assert.equal(requests.length,3)
    assert.match(JSON.stringify(requests), /请避免出现：模糊、水印/)
    for (const id of [imageId,videoId]) assert.match((sqlite.prepare('SELECT prompt FROM sys_task WHERE id=?').get(id) as any).prompt, /请避免出现：模糊、水印/)
    const shotPrompt = (sqlite.prepare('SELECT prompt FROM sys_task WHERE id=?').get(videoId) as any).prompt
    assert.equal(shotPrompt.split('请避免出现：').length,2)
    assert.equal((sqlite.prepare('SELECT prompt FROM sys_task WHERE id=?').get(otherId) as any).prompt,'无项目图片')
  } finally { globalThis.fetch = originalFetch }
})
