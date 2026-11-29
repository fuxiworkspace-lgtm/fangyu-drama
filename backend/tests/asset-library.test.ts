import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { Hono } from 'hono'

test('image library persists, deduplicates, and rejects invalid images', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'fangyu-library-'))
  process.env.SQLITE_PATH = path.join(dir,'test.sqlite')
  process.env.HUOBAO_DATA_DIR = dir
  process.env.STORAGE_PATH = path.join(dir,'static')
  process.env.MYSQL_AUTO_IMPORT = 'false'
  const { default: routes } = await import('../src/routes/asset-library.ts')
  const { sqlite } = await import('../src/db/index.ts')
  const app = new Hono().route('/assets',routes)
  const bytes = await sharp({create:{width:8,height:8,channels:3,background:'#789'}}).png().toBuffer()
  const send = async (data: Uint8Array) => { const form = new FormData(); form.append('file',new File([data as BlobPart],'test.png')); form.append('name','测试人物'); form.append('category','人物'); form.append('source','测试'); return app.request('/assets',{method:'POST',body:form}) }
  const first = await (await send(bytes)).json() as any
  assert.equal(first.data.duplicate,false)
  assert.match(first.data.item.image_url,/^static\/uploads\//)
  assert.equal((await (await send(bytes)).json() as any).data.duplicate,true)
  assert.equal((await send(Buffer.from('not image'))).status,400)
  const list = await (await app.request('/assets')).json() as any
  assert.equal(list.data.length,1)
  assert.equal(list.data[0].source,'测试')
  sqlite.prepare("INSERT INTO characters (id,drama_id,name,created_at,updated_at) VALUES (1,1,'角色','now','now')").run()
  sqlite.prepare("INSERT INTO asset_library (id,name,category,image_url,sha256,created_at) VALUES (2,'西服','服饰','static/uploads/suit.png','suit','now'),(3,'办公室','场景','static/uploads/scene.png','scene','now')").run()
  const bind = (asset_id: number, target_type: string, target_id = 1) => app.request('/assets/bindings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({asset_id,target_type,target_id})})
  assert.equal((await bind(2,'character')).status,200)
  assert.equal((await (await bind(2,'character')).json() as any).data.duplicate,true)
  assert.equal((await bind(3,'character')).status,400)
  sqlite.prepare("INSERT INTO asset_library (id,name,category,image_url,sha256,created_at) VALUES (4,'眼镜','道具','static/uploads/glasses.png','glasses','now')").run()
  assert.equal((await bind(4,'character')).status,200)
  const propBinding = (await (await app.request('/assets/bindings?type=character&target_id=1')).json() as any).data.find((x: any) => x.asset_id === 4)
  assert.equal((await app.request(`/assets/bindings/${propBinding.id}`,{method:'DELETE'})).status,200)
  const bindings = (await (await app.request('/assets/bindings?type=character&target_id=1')).json() as any).data
  assert.equal(bindings.length,1)
  const { libraryReferences, combineLibraryReferences } = await import('../src/services/library-references.ts')
  const combined = combineLibraryReferences('提示词',['static/uploads/face.png'],libraryReferences('character',1),'character')
  assert.deepEqual(combined.images,['static/uploads/face.png','static/uploads/suit.png'])
  assert.match(combined.prompt,/第2张参考图（服饰：西服）/)
  assert.throws(() => combineLibraryReferences('x',Array.from({length:6},(_,i)=>`face${i}`),libraryReferences('character',1),'character'),/最多 6 张/)
  assert.equal((await app.request(`/assets/bindings/${bindings[0].id}`,{method:'DELETE'})).status,200)
  assert.equal(libraryReferences('character',1).length,0)
  const voices = (await (await app.request('/assets/voices')).json() as any).data
  assert.equal(voices.length,4)
  const voiceBody = {name:'测试音色',provider:'minimax',voice_id:'test-voice',model:'test-model'}
  const saveVoice = (voice: object) => app.request('/assets/voices',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(voice)})
  assert.equal((await saveVoice(voiceBody)).status,200)
  assert.equal((await (await saveVoice(voiceBody)).json() as any).data.duplicate,true)
  assert.equal((await saveVoice({...voiceBody,provider:'invalid'})).status,400)
  assert.equal((await (await app.request('/assets/voices')).json() as any).data.length,5)
  sqlite.close(); await fs.rm(dir,{recursive:true,force:true})
})
