import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import crypto from 'node:crypto'
import sharp from 'sharp'
import { sqlite } from '../db/index.js'
import { characterReferenceImages } from '../services/character-reference.js'
import { saveUploadedFile } from '../utils/storage.js'
import { badRequest, success, now } from '../utils/response.js'
import officialVoices from '../data/doubao-voices-3.js'

const app = new Hono()
const categories = ['人物', '场景', '服饰', '发型', '鞋子', '道具']
app.get('/voice-services', c => success(c, sqlite.prepare("SELECT id,name,provider,priority FROM ai_service_configs WHERE service_type='speech' AND is_active=1 AND api_key != '' AND provider IN ('volcengine','minimax') ORDER BY priority DESC,id ASC").all()))
app.get('/voices', c => {
  const saved = sqlite.prepare('SELECT id,name,provider,voice_id,model FROM voice_library ORDER BY id').all() as Array<{id:number; name:string; provider:string; voice_id:string; model:string}>
  const catalog = officialVoices.map(v => {
    const existing = saved.find(s => s.provider === 'volcengine' && s.voice_id === v.voice_id && s.model === 'doubao-seed-tts-3.0')
    return { ...v, id: existing?.id ?? `official:${v.voice_id}`, provider: 'volcengine', model: 'doubao-seed-tts-3.0', source: '火山引擎官方目录' }
  })
  const ids = new Set(catalog.map(v => v.voice_id))
  return success(c, [...catalog, ...saved.filter(v => !(v.provider === 'volcengine' && v.model === 'doubao-seed-tts-3.0' && ids.has(v.voice_id)))])
})
app.post('/voices', async c => {
  const b = await c.req.json()
  const name = String(b.name || '').trim().slice(0,100), provider = String(b.provider || ''), voiceId = String(b.voice_id || '').trim(), model = String(b.model || '').trim()
  if (!name || !['minimax','volcengine'].includes(provider) || !voiceId || voiceId.length > 200 || !model || model.length > 200) return badRequest(c,'请填写音色名称、服务商、音色 ID 和语音模型')
  const result = sqlite.prepare('INSERT OR IGNORE INTO voice_library(name,provider,voice_id,model) VALUES (?,?,?,?)').run(name,provider,voiceId,model)
  return success(c,{ duplicate: !result.changes })
})
app.get('/bindings', c => {
  const type = c.req.query('type')
  const target = Number(c.req.query('target_id'))
  if (!['character','scene','prop'].includes(type || '') || !Number.isSafeInteger(target) || target <= 0) return badRequest(c, '目标无效')
  return success(c, sqlite.prepare(`SELECT b.id,b.asset_id,b.target_type,b.target_id,a.name,a.category,a.image_url FROM asset_library_bindings b JOIN asset_library a ON a.id=b.asset_id WHERE b.target_type=? AND b.target_id=? ORDER BY b.id`).all(type, target))
})
app.post('/bindings', async c => {
  const body = await c.req.json()
  const type = body.target_type as string
  const targetId = Number(body.target_id), assetId = Number(body.asset_id)
  const table = ({ character: 'characters', scene: 'scenes', prop: 'props' } as Record<string,string>)[type]
  if (!table || !Number.isSafeInteger(targetId) || targetId <= 0 || !Number.isSafeInteger(assetId) || assetId <= 0) return badRequest(c, '素材或目标无效')
  const asset = sqlite.prepare('SELECT id,category,image_url FROM asset_library WHERE id=?').get(assetId) as {id:number;category:string;image_url:string} | undefined
  const target = sqlite.prepare(`SELECT id FROM ${table} WHERE id=? AND deleted_at IS NULL`).get(targetId)
  const allowed = type === 'character' ? ['服饰','发型','鞋子','道具'] : type === 'scene' ? ['场景'] : ['道具']
  if (!asset || !target || !allowed.includes(asset.category)) return badRequest(c, '素材类别或目标不匹配')
  const count = (sqlite.prepare('SELECT COUNT(*) AS n FROM asset_library_bindings WHERE target_type=? AND target_id=?').get(type,targetId) as {n:number}).n
  const exists = sqlite.prepare('SELECT id FROM asset_library_bindings WHERE target_type=? AND target_id=? AND asset_id=?').get(type,targetId,assetId)
  if (!exists && count >= 6) return badRequest(c, '每个目标最多绑定 6 张素材参考图')
  if (!exists && type === 'character') {
    const char = sqlite.prepare('SELECT reference_images AS referenceImages, local_path AS localPath, image_url AS imageUrl FROM characters WHERE id=?').get(targetId) as { referenceImages: string | null; localPath: string | null; imageUrl: string | null }
    const existingImages = sqlite.prepare('SELECT a.image_url FROM asset_library_bindings b JOIN asset_library a ON a.id=b.asset_id WHERE b.target_type=? AND b.target_id=?').all(type,targetId) as { image_url:string }[]
    if (new Set([...characterReferenceImages(char), ...existingImages.map(x => x.image_url), asset.image_url]).size > 6) return badRequest(c, '人物照片和素材参考图合计最多 6 张')
  }
  sqlite.prepare('INSERT OR IGNORE INTO asset_library_bindings (asset_id,target_type,target_id,created_at) VALUES (?,?,?,?)').run(assetId,type,targetId,now())
  return success(c, { duplicate: !!exists })
})
app.delete('/bindings/:id', c => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return badRequest(c, '引用无效')
  sqlite.prepare('DELETE FROM asset_library_bindings WHERE id=?').run(id)
  return success(c)
})
app.get('/', c => {
  const rows = sqlite.prepare('SELECT id,name,category,image_url,source,created_at FROM asset_library ORDER BY id DESC').all()
  return success(c, rows)
})
app.post('/', bodyLimit({maxSize: 15 * 1024 * 1024 + 65536, onError: c => badRequest(c, '图片不能超过 15 MB')}), async c => {
  const body = await c.req.parseBody()
  const file = body.file
  const category = String(body.category || '')
  const name = String(body.name || '').trim().slice(0, 120)
  const source = String(body.source || '').trim().slice(0, 300)
  if (!(file instanceof File) || !file.size || file.size > 15 * 1024 * 1024 || !name || !categories.includes(category)) return badRequest(c, '请选择图片并填写素材名称和分类')
  const bytes = await file.arrayBuffer()
  const data = Buffer.from(bytes)
  let format: string | undefined
  try { format = (await sharp(data, {limitInputPixels: 40000000}).metadata()).format } catch { return badRequest(c, '图片格式无效或图片过大') }
  if (!format || !['jpeg', 'png', 'webp'].includes(format)) return badRequest(c, '仅支持 JPG、PNG、WebP 图片')
  const hash = crypto.createHash('sha256').update(data).digest('hex')
  const existing = sqlite.prepare('SELECT id,name,category,image_url,source,created_at FROM asset_library WHERE sha256 = ?').get(hash)
  if (existing) return success(c, { item: existing, duplicate: true })
  const imageUrl = await saveUploadedFile(bytes, 'uploads', `asset.${format === 'jpeg' ? 'jpg' : format}`)
  const row = sqlite.prepare('INSERT INTO asset_library (name,category,image_url,sha256,source,created_at) VALUES (?,?,?,?,?,?) RETURNING id,name,category,image_url,source,created_at').get(name, category, imageUrl, hash, source || null, now())
  return success(c, { item: row, duplicate: false })
})
export default app
