import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'character-reference-'))
process.env.SQLITE_PATH = path.join(root, 'test.sqlite')
process.env.HUOBAO_DATA_DIR = root
process.env.STORAGE_PATH = path.join(root, 'static')
process.env.MYSQL_AUTO_IMPORT = 'false'
const { db, schema } = await import('../src/db/index.ts')
const { default: routes } = await import('../src/routes/characters.ts')
const { GeminiImageAdapter } = await import('../src/services/adapters/gemini-image.ts')
const app = new Hono().route('/characters', routes)
let requests: { url: string, body: Buffer }[] = []
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', c => chunks.push(c))
  req.on('end', () => {
    requests.push({ url: req.url || '', body: Buffer.concat(chunks) })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ data: [{ b64_json: image.toString('base64') }] }))
  })
})
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${(server.address() as any).port}`
const image = await sharp({ create: { width: 12, height: 12, channels: 3, background: '#ab7345' } }).png().toBuffer()
await fs.mkdir(path.join(root, 'static/uploads'), { recursive: true })
await fs.writeFile(path.join(root, 'static/uploads/portrait.png'), image)
const ts = new Date().toISOString()
const config = db.insert(schema.aiServiceConfigs).values({serviceType:'image',provider:'openai',name:'mock',baseUrl:base,apiKey:'test',model:'["gpt-image-2"]',createdAt:ts,updatedAt:ts}).returning().get()
const ep = db.insert(schema.episodes).values({dramaId:1,episodeNumber:1,title:'test',imageConfigId:config.id,createdAt:ts,updatedAt:ts}).returning().get()
const char = db.insert(schema.characters).values({dramaId:1,name:'角色',finalPrompt:'角色图',imageUrl:'static/uploads/portrait.png',createdAt:ts,updatedAt:ts}).returning().get()
async function call(url: string, method: string, body: unknown) { const r = await app.request(url, {method,headers:{'content-type':'application/json'},body:JSON.stringify(body)}); return {status:r.status, json:await r.json() as any} }
async function wait(id: number) { for(let i=0;i<500;i++){ const row=db.select().from(schema.sysTask).where(eq(schema.sysTask.id,id)).get()!; if(['completed','failed'].includes(row.status || '')) return row; await new Promise(r=>setTimeout(r,10)) } throw Error('task timeout') }
after(async () => { await new Promise<void>(r=>server.close(()=>r())); await fs.rm(root,{recursive:true,force:true}) })

test('uploaded photo goes to edits and survives result writeback', async () => {
  const response = await call(`/characters/${char.id}/generate-image`,'POST',{episode_id:ep.id})
  assert.equal(response.status,200)
  const task=await wait(response.json.data.image_generation_id)
  assert.equal(task.status,'completed',task.errorMsg || '')
  assert.equal(requests[0].url,'/v1/images/edits')
  assert.match(requests[0].body.toString('latin1'),/name="image\[\]"/)
  assert.match(task.prompt || '',/参考照片作为人物身份依据/)
  const saved=db.select().from(schema.characters).where(eq(schema.characters.id,char.id)).get()!
  assert.deepEqual(JSON.parse(saved.referenceImages!),['static/uploads/portrait.png'])
  assert.notEqual(saved.imageUrl,'static/uploads/portrait.png')
  const second=await call(`/characters/${char.id}/generate-image`,'POST',{episode_id:ep.id})
  assert.equal((await wait(second.json.data.image_generation_id)).status,'completed')
  assert.equal(requests[1].url,'/v1/images/edits')
})
test('missing reference fails rather than generating without it', async () => {
  await call(`/characters/${char.id}`,'PUT',{reference_images:['static/uploads/missing.png']})
  const response=await call(`/characters/${char.id}/generate-image`,'POST',{episode_id:ep.id})
  const task=await wait(response.json.data.image_generation_id)
  assert.equal(task.status,'failed')
  assert.match(task.errorMsg || '',/参考图片读取失败/)
  assert.equal(requests.length,2)
})
test('clearing reference opts out of old-upload fallback', async () => {
  await call(`/characters/${char.id}`,'PUT',{reference_images:[],image_url:'static/uploads/portrait.png'})
  const response=await call(`/characters/${char.id}/generate-image`,'POST',{episode_id:ep.id})
  assert.equal((await wait(response.json.data.image_generation_id)).status,'completed')
  assert.equal(requests[2].url,'/v1/images/generations')
})
test('official Gemini uses image-capable request with references', () => {
  const adapter=new GeminiImageAdapter()
  const r=adapter.buildGenerateRequest({provider:'gemini',baseUrl:'https://generativelanguage.googleapis.com',apiKey:'test',model:'gemini-3-pro-image'} as any,{model:'gemini-3-pro-image',prompt:'test',referenceImages:JSON.stringify([`data:image/png;base64,${image.toString('base64')}`])} as any)
  assert.match(r.url,/generateContent/)
  assert.ok((r.body as any).contents[0].parts[0].inline_data.data)
})
test('six references are preserved, sent together, capped, and removable individually', async () => {
  const paths = Array.from({length: 6}, (_, i) => `static/uploads/photo-${i}.png`)
  for (const p of paths) await fs.writeFile(path.join(root, p), image)
  const added = await call(`/characters/${char.id}/reference-images`, 'POST', {action:'add', paths})
  assert.equal(added.status, 200)
  assert.deepEqual(added.json.data.reference_images, paths)
  const generated = await call(`/characters/${char.id}/generate-image`, 'POST', {episode_id:ep.id})
  assert.equal((await wait(generated.json.data.image_generation_id)).status, 'completed')
  assert.equal(requests[3].url, '/v1/images/edits')
  assert.equal((requests[3].body.toString('latin1').match(/name="image\[\]"/g) || []).length, 6)
  const extra = await call(`/characters/${char.id}/reference-images`, 'POST', {action:'add', paths:['static/uploads/extra.png']})
  assert.equal(extra.status,400)
  const removed = await call(`/characters/${char.id}/reference-images`, 'POST', {action:'remove', paths:[paths[2]]})
  assert.deepEqual(removed.json.data.reference_images, paths.filter(p => p !== paths[2]))
  const saved = db.select().from(schema.characters).where(eq(schema.characters.id,char.id)).get()!
  assert.deepEqual(JSON.parse(saved.referenceImages!), paths.filter(p => p !== paths[2]))
})
test('locked appearance survives new image writeback and changes only when explicitly confirmed', async () => {
  await call(`/characters/${char.id}`, 'PUT', {appearance:'清瘦', styling:'深色西服'})
  const before = db.select().from(schema.characters).where(eq(schema.characters.id, char.id)).get()!
  const expected = {expected_image_url:before.imageUrl, expected_appearance:before.appearance, expected_styling:before.styling}
  const locked = await call(`/characters/${char.id}/appearance-lock`, 'POST', {action:'lock', ...expected})
  assert.equal(locked.status, 200)
  assert.equal(locked.json.data.locked_image_url, before.imageUrl)
  await call(`/characters/${char.id}`, 'PUT', {image_url:'static/uploads/new-look.png', styling:'白衬衫'})
  const afterUpdate = db.select().from(schema.characters).where(eq(schema.characters.id, char.id)).get()!
  assert.equal(afterUpdate.lockedImageUrl, before.imageUrl)
  assert.equal(afterUpdate.lockedStyling, '深色西服')
  const stale = await call(`/characters/${char.id}/appearance-lock`, 'POST', {action:'lock', ...expected})
  assert.equal(stale.status, 400)
  const replace = await call(`/characters/${char.id}/appearance-lock`, 'POST', {action:'lock', expected_image_url:afterUpdate.imageUrl, expected_appearance:afterUpdate.appearance, expected_styling:afterUpdate.styling})
  assert.equal(replace.json.data.locked_image_url, afterUpdate.imageUrl)
  assert.equal(replace.json.data.locked_styling, '白衬衫')
  const unlock = await call(`/characters/${char.id}/appearance-lock`, 'POST', {action:'unlock'})
  assert.equal(unlock.json.data.locked_image_url, null)
})
