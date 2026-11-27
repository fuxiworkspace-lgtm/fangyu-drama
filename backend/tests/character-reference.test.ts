import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

const tmp = mkdtempSync(path.join(os.tmpdir(), 'fangyu-character-card-'))
process.env.SQLITE_PATH = path.join(tmp,'test.sqlite')
process.env.HUOBAO_DATA_DIR = tmp
process.env.MYSQL_AUTO_IMPORT = 'false'
const { sqlite } = await import('../src/db/index.js')
const { default: upload } = await import('../src/routes/upload.js')
const { default: characters } = await import('../src/routes/characters.js')
const { characterReferenceImages } = await import('../src/services/character-reference.js')
const { GeminiImageAdapter } = await import('../src/services/adapters/gemini-image.js')
const { VolcEngineImageAdapter } = await import('../src/services/adapters/volcengine-image.js')
const ts = new Date().toISOString()
sqlite.prepare('INSERT INTO dramas (id,title,created_at,updated_at) VALUES (1,?,?,?)').run('测试',ts,ts)
sqlite.prepare('INSERT INTO episodes (id,drama_id,episode_number,title,created_at,updated_at) VALUES (1,1,1,?,?,?)').run('测试集',ts,ts)
sqlite.prepare('INSERT INTO characters (id,drama_id,name,final_prompt,created_at,updated_at) VALUES (1,1,?,?,?,?)').run('小林','人物立绘',ts,ts)
sqlite.prepare('INSERT INTO ai_service_configs (id,service_type,provider,name,base_url,api_key,model,is_active,created_at,updated_at) VALUES (1,?,?,?,?,?,?,1,?,?)').run('image','openai','测试','https://example.invalid','fake-key',JSON.stringify(['gpt-image-2']),ts,ts)
const read = () => sqlite.prepare('SELECT image_url,local_path,reference_images FROM characters WHERE id=1').get() as any
const update = (payload:any) => characters.request('/1',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(payload)})
const start = () => characters.request('/1/generate-image',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({episode_id:1,config_id:1})})

test('uploaded character card is passed to image editing and retained after generated image changes', async () => {
  const png = await sharp({create:{width:30,height:40,channels:3,background:'#c2876b'}}).png().toBuffer()
  const form = new FormData(); form.append('file',new File([new Uint8Array(png)],'card.png',{type:'image/png'}))
  const response = await upload.request('/image',{method:'POST',body:form})
  assert.equal(response.status,200)
  const card = (await response.json() as any).data.path
  assert.equal((await update({image_url:card,local_path:card})).status,200)
  assert.deepEqual(JSON.parse(read().reference_images),[card])
  const received: any[] = []; const originalFetch = globalThis.fetch
  globalThis.fetch = (async (url:any,init:any) => { received.push({url:String(url),body:init.body}); return new Response('{"error":"mock"}',{status:400}) }) as any
  try {
    const first = await start(); assert.equal(first.status,200,await first.clone().text())
    for (let i=0;i<100&&received.length<1;i++) await new Promise(r=>setTimeout(r,10))
    assert.match(received[0].url,/\/images\/edits$/)
    assert.ok(received[0].body instanceof FormData)
    assert.equal(received[0].body.getAll('image[]').length,1)
    assert.match(received[0].body.get('prompt'),/参考所附人物卡/)
    sqlite.prepare("UPDATE characters SET image_url='static/images/generated.png' WHERE id=1").run()
    assert.deepEqual(JSON.parse(read().reference_images),[card])
    const second = await start(); assert.equal(second.status,200)
    for (let i=0;i<100&&received.length<2;i++) await new Promise(r=>setTimeout(r,10))
    assert.equal(received[1].body.getAll('image[]').length,1)
    assert.equal((await update({reference_images:[]})).status,200)
    const removed = read(); assert.deepEqual(characterReferenceImages({referenceImages:removed.reference_images,localPath:removed.local_path,imageUrl:removed.image_url}),[])
  } finally { globalThis.fetch = originalFetch }
})

test('old uploads remain usable; invalid explicit reference is rejected', async () => {
  assert.deepEqual(characterReferenceImages({localPath:'static/uploads/old.png',imageUrl:'static/images/result.png'}),['static/uploads/old.png'])
  assert.deepEqual(characterReferenceImages({imageUrl:'static/images/generated.png'}),[])
  assert.equal((await update({reference_images:['../../secret']})).status,400)
})

test('Gemini and Volcengine adapters actually include supplied reference images', () => {
  const data = 'data:image/png;base64,YWJj'
  const config:any = { model:'gemini-3-pro-image',baseUrl:'https://generativelanguage.googleapis.com',apiKey:'fake' }
  const record:any = { prompt:'生成角色',referenceImages:JSON.stringify([data]) }
  const google = new GeminiImageAdapter().buildGenerateRequest(config,record)
  assert.match(google.url,/generateContent/)
  assert.ok((google.body as any).contents[0].parts.some((p:any)=>p.inline_data?.data === 'YWJj'))
  const volc = new VolcEngineImageAdapter().buildGenerateRequest({...config,model:'seedream'},record)
  assert.equal((volc.body as any).image,data)
})
