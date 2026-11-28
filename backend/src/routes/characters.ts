import { characterReferenceImages } from '../services/character-reference.js'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { and, eq, isNull } from 'drizzle-orm'
import fs from 'node:fs/promises'
import { db, getInsertId, schema } from '../db/index.js'
import { success, created, badRequest, notFound, now } from '../utils/response.js'
import { AUDIO_MAX_BYTES, AudioUploadError, saveAudioUpload } from '../utils/audio-upload.js'
import { getAbsolutePath } from '../utils/storage.js'
import { toSnakeCase } from '../utils/transform.js'
import { generateImage } from '../services/generation.js'
import { getDramaStylePrompt } from '../services/style-preset.js'
import { ensureCharacterFinalPrompt } from '../services/final-prompt.js'
import { logTaskError, logTaskStart, logTaskSuccess } from '../utils/task-logger.js'

const app = new Hono()
const CHARACTER_IMAGE_SIZE = '1920x1080'

// 用户上传的角色音色样本独立于生图和 AI 提取，跨剧集复用同一个角色绑定。
app.post('/:id/voice', bodyLimit({ maxSize: AUDIO_MAX_BYTES + 64 * 1024,
  onError: c => badRequest(c, '音频文件大小不能超过 20MB'),
}), async c => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return badRequest(c, '角色编号无效')
  const condition = and(eq(schema.characters.id, id), isNull(schema.characters.deletedAt))
  const char = db.select({ id: schema.characters.id }).from(schema.characters).where(condition).get()
  if (!char) return notFound(c, '角色不存在')
  let uploadedPath: string | undefined
  try {
    const body = await c.req.parseBody()
    const audio = await saveAudioUpload(body.file)
    uploadedPath = audio.path
    const updated = db.update(schema.characters)
      .set({ voiceAudioUrl: audio.path, voiceAudioName: audio.name, updatedAt: now() })
      .where(condition).returning({ id: schema.characters.id }).get()
    if (!updated) {
      await fs.unlink(getAbsolutePath(audio.path))
      return notFound(c, '角色不存在')
    }
    return success(c, { voice_audio_url: audio.path, voice_audio_name: audio.name })
  } catch (error) {
    if (uploadedPath) await fs.unlink(getAbsolutePath(uploadedPath)).catch(() => {})
    if (error instanceof AudioUploadError) return badRequest(c, error.message)
    throw error
  }
})

// 将服务商生成的短语音保存为角色参考样本；密钥仅用于本次请求。
app.post('/:id/voice/synthesize', async c => {
  const id = Number(c.req.param('id'))
  const condition = and(eq(schema.characters.id, id), isNull(schema.characters.deletedAt))
  if (!Number.isSafeInteger(id) || id <= 0 || !db.select({ id: schema.characters.id }).from(schema.characters).where(condition).get()) return notFound(c, '角色不存在')
  const body = await c.req.json()
  const provider = String(body.provider || '')
  const voice = String(body.voice_id || '').trim()
  const key = String(body.api_key || '').trim()
  const text = String(body.text || '').trim()
  if (!['minimax', 'volcengine'].includes(provider) || !voice || voice.length > 200 || !key || !text || text.length > 80) return badRequest(c, '请填写服务商、密钥、音色 ID 和不超过 80 字的试听文本')
  try {
    let audio: Buffer
    if (provider === 'minimax') {
      const response = await fetch('https://api.minimaxi.com/v1/t2a_v2', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ model: String(body.model || 'speech-2.6-hd'), text, stream: false, voice_setting: { voice_id: voice, speed: 1, vol: 1, pitch: 0 }, audio_setting: { format: 'mp3', sample_rate: 24000 }, output_format: 'hex' }), signal: AbortSignal.timeout(60000) })
      const result: any = await response.json()
      if (!response.ok || result.base_resp?.status_code || !result.data?.audio) throw new Error(`MiniMax 合成失败：${result.base_resp?.status_msg || response.status}`)
      if (!/^[0-9a-f]+$/i.test(result.data.audio) || result.data.audio.length % 2) throw new Error('音频响应格式无效')
      audio = Buffer.from(result.data.audio, 'hex')
    } else {
      const response = await fetch(`https://voice.cn-beijing.volces.com/api/v3/text-to-speech/${encodeURIComponent(voice)}/streaming`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': key }, body: JSON.stringify({ text, model_id: String(body.model || 'doubao-seed-tts-3.0'), output_format: { format: 'mp3', sample_rate: 24000 } }), signal: AbortSignal.timeout(60000) })
      if (!response.ok) throw new Error(`火山引擎合成失败（HTTP ${response.status}），请检查密钥与音色权限`)
      const events = (await response.text()).split('\n').filter(Boolean).map(line => JSON.parse(line))
      const failure = events.find((e: any) => e.event === 'error')
      if (failure) throw new Error('火山引擎合成失败，请检查音色 ID 和账号权限')
      audio = Buffer.concat(events.filter((e: any) => e.event === 'audio' && e.audio).map((e: any) => Buffer.from(e.audio, 'base64')))
    }
    if (!audio.length || audio.length > AUDIO_MAX_BYTES) throw new Error('生成音频为空或过大')
    const saved = await saveAudioUpload(new File([new Uint8Array(audio)], `${provider}-${voice.replace(/[^a-zA-Z0-9_-]/g, '_')}.mp3`, { type: 'audio/mpeg' }))
    const updated = db.update(schema.characters).set({ voiceAudioUrl: saved.path, voiceAudioName: saved.name, updatedAt: now() }).where(condition).returning({ id: schema.characters.id }).get()
    if (!updated) { await fs.unlink(getAbsolutePath(saved.path)).catch(() => {}); return notFound(c, '角色不存在') }
    return success(c, { voice_audio_url: saved.path, voice_audio_name: saved.name })
  } catch (error: any) {
    return badRequest(c, error?.message || '语音合成失败')
  }
})

// 只移除角色绑定，不删除可能仍被引用的媒体文件。
app.delete('/:id/voice', async c => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return badRequest(c, '角色编号无效')
  const updated = db.update(schema.characters)
    .set({ voiceAudioUrl: null, voiceAudioName: null, updatedAt: now() })
    .where(and(eq(schema.characters.id, id), isNull(schema.characters.deletedAt)))
    .returning({ id: schema.characters.id }).get()
  if (!updated) return notFound(c, '角色不存在')
  return success(c, { voice_audio_url: null, voice_audio_name: null })
})

// POST /characters — 手动新增角色（传入 episode_id 时关联到该集）
app.post('/', async (c) => {
  const body = await c.req.json()
  if (!body.drama_id) return badRequest(c, 'drama_id 必填')
  if (!body.name?.trim()) return badRequest(c, '名称必填')
  const ts = now()
  const res = await db.insert(schema.characters).values({
    name: body.name.trim(),
    role: body.role || '',
    description: body.description || '',
    appearance: body.appearance || '',
    styling: body.styling || '',
    dramaId: body.drama_id,
    createdAt: ts,
    updatedAt: ts,
  })
  const charId = getInsertId(res)
  if (body.episode_id) {
    const existing = await db.select().from(schema.episodeCharacters)
      .where(and(eq(schema.episodeCharacters.episodeId, Number(body.episode_id)), eq(schema.episodeCharacters.characterId, charId)))
    if (!existing.length) {
      await db.insert(schema.episodeCharacters).values({ episodeId: Number(body.episode_id), characterId: charId, createdAt: ts })
    }
  }
  const [row] = await db.select().from(schema.characters).where(eq(schema.characters.id, charId))
  return created(c, toSnakeCase(row))
})

function characterImagePrompt(char: typeof schema.characters.$inferSelect, stylePrompt = '') {
  return [
    stylePrompt || '',
    char.name,
    char.appearance || char.description || '人物立绘',
    char.styling || '',
    '16:9 横版角色定妆照',
    '半身角色海报构图',
    '正面',
    '高质量',
    '白色背景',
  ].filter(Boolean).join(', ')
}

// PUT /characters/:id
app.put('/:id', async (c) => {
  const id = Number(c.req.param('id'))
  const body = await c.req.json()
  const updates: Record<string, any> = { updatedAt: now() }
  for (const key of ['name', 'role', 'description', 'appearance', 'styling', 'imageUrl', 'localPath']) {
    const snakeKey = key.replace(/[A-Z]/g, m => '_' + m.toLowerCase())
    if (snakeKey in body) updates[key] = body[snakeKey]
    else if (key in body) updates[key] = body[key]
  }
  // 手动上传的照片独立保存为参考图；生成结果回写 image_url 时不覆盖它。
  if ('reference_images' in body) {
    if (!Array.isArray(body.reference_images) || body.reference_images.length > 6 || body.reference_images.some((v: unknown) => typeof v !== 'string' || !/^\/?static\/uploads\/[^/\\]+$/.test(v) || v.includes('..'))) return badRequest(c, '参考图地址无效或超过 6 张')
    updates.referenceImages = JSON.stringify(body.reference_images)
  } else if (typeof body.image_url === 'string' && /^\/?static\/uploads\//.test(body.image_url)) {
    updates.referenceImages = JSON.stringify([body.image_url])
  }
  // 手动编辑最终提示词时以传入值为准；未传入则保留原值（修改信息时不再自动置空）
  if (body.final_prompt !== undefined) updates.finalPrompt = body.final_prompt || null
  else if (body.finalPrompt !== undefined) updates.finalPrompt = body.finalPrompt || null
  await db.update(schema.characters).set(updates).where(eq(schema.characters.id, id))
  return success(c)
})

// 单次操作添加或移除参考图，避免多个页面同时操作时覆盖其他参考图。
app.post('/:id/reference-images', async c => {
  const id = Number(c.req.param('id'))
  const body = await c.req.json()
  const char = db.select().from(schema.characters).where(and(eq(schema.characters.id, id), isNull(schema.characters.deletedAt))).get()
  if (!char) return notFound(c, '角色不存在')
  const paths = body.paths
  if (!Array.isArray(paths) || !paths.length || paths.some((v: unknown) => typeof v !== 'string' || !/^\/?static\/uploads\/[^/\\]+$/.test(v) || v.includes('..'))) return badRequest(c, '参考图地址无效')
  if (!['add', 'remove'].includes(body.action)) return badRequest(c, '操作无效')
  const existing = characterReferenceImages(char)
  const refs = body.action === 'add' ? [...new Set([...existing, ...paths])] : existing.filter(p => !paths.includes(p))
  if (refs.length > 6) return badRequest(c, '每个角色最多可绑定 6 张参考图')
  const updates: Record<string, any> = { referenceImages: JSON.stringify(refs), updatedAt: now() }
  if (body.action === 'add' && !char.imageUrl) { updates.imageUrl = paths[0]; updates.localPath = paths[0] }
  db.update(schema.characters).set(updates).where(eq(schema.characters.id, id)).run()
  return success(c, { reference_images: refs })
})

function withReferenceIdentity(prompt: string, refs: string[]) {
  return refs.length ? `以提供的参考所附人物卡，参考照片作为人物身份依据，优先保持同一人的脸型、五官、发型、年龄特征和肤色；文字中与照片冲突的外貌描述以照片为准。保持人物可辨认，并依据下述要求制作角色设定图。\n\n${prompt}` : prompt
}

// DELETE /characters/:id
app.delete('/:id', async (c) => {
  const id = Number(c.req.param('id'))
  await db.update(schema.characters).set({ deletedAt: now() }).where(eq(schema.characters.id, id))
  return success(c)
})

// POST /characters/:id/generate-image
app.post('/:id/generate-image', async (c) => {
  const id = Number(c.req.param('id'))
  const body = await c.req.json()
  const [char] = await db.select().from(schema.characters).where(eq(schema.characters.id, id))
  if (!char) return badRequest(c, '角色不存在')
  if (!body.episode_id) return badRequest(c, 'episode_id 必填')

  const [ep] = await db.select().from(schema.episodes).where(eq(schema.episodes.id, Number(body.episode_id)))
  if (!ep) return badRequest(c, '剧集不存在')

  const stylePrompt = await getDramaStylePrompt(char.dramaId)
  const finalPrompt = await ensureCharacterFinalPrompt(char, ep.id, false, { model: body.text_model, configId: body.text_config_id ?? undefined })
  const references = characterReferenceImages(char)
  const prompt = withReferenceIdentity(finalPrompt || characterImagePrompt(char, stylePrompt), references)
  try {
    logTaskStart('CharacterImage', 'generate', { characterId: id, episodeId: ep.id, dramaId: char.dramaId })
    if (references.length && !char.referenceImages) await db.update(schema.characters).set({ referenceImages: JSON.stringify(references) }).where(eq(schema.characters.id, id))
    const genId = await generateImage({ characterId: id, dramaId: char.dramaId, prompt, referenceImages: references, model: body.model, size: CHARACTER_IMAGE_SIZE, configId: body.config_id ?? ep.imageConfigId ?? undefined })
    logTaskSuccess('CharacterImage', 'generate', { characterId: id, generationId: genId })
    return success(c, { image_generation_id: genId })
  } catch (err: any) {
    logTaskError('CharacterImage', 'generate', { characterId: id, error: err.message })
    return badRequest(c, err.message)
  }
})

// POST /characters/:id/generate-prompt — 独立生成/重新生成三视图最终提示词（不生图）
app.post('/:id/generate-prompt', async (c) => {
  const id = Number(c.req.param('id'))
  const body = await c.req.json()
  const [char] = await db.select().from(schema.characters).where(eq(schema.characters.id, id))
  if (!char) return badRequest(c, '角色不存在')
  if (!body.episode_id) return badRequest(c, 'episode_id 必填')

  const [ep] = await db.select().from(schema.episodes).where(eq(schema.episodes.id, Number(body.episode_id)))
  if (!ep) return badRequest(c, '剧集不存在')

  logTaskStart('FinalPrompt', 'character-generate', { characterId: id, episodeId: ep.id, force: !!body.force })
  const finalPrompt = await ensureCharacterFinalPrompt(char, ep.id, !!body.force, { model: body.text_model, configId: body.text_config_id ?? undefined })
  if (!finalPrompt) {
    logTaskError('FinalPrompt', 'character-generate', { characterId: id, error: 'agent returned empty prompt' })
    return badRequest(c, '最终提示词生成失败，请重试')
  }
  logTaskSuccess('FinalPrompt', 'character-generate', { characterId: id })
  return success(c, { final_prompt: finalPrompt })
})

// POST /characters/batch-generate-images
app.post('/batch-generate-images', async (c) => {
  const body = await c.req.json()
  const ids: number[] = body.character_ids || []
  if (!body.episode_id) return badRequest(c, 'episode_id 必填')
  const [ep] = await db.select().from(schema.episodes).where(eq(schema.episodes.id, Number(body.episode_id)))
  if (!ep) return badRequest(c, '剧集不存在')
  const results: number[] = []
  const stylePrompt = await getDramaStylePrompt(ep.dramaId)
  for (const cid of ids) {
    const [char] = await db.select().from(schema.characters).where(eq(schema.characters.id, cid))
    if (!char) continue
    const finalPrompt = await ensureCharacterFinalPrompt(char, ep.id, false, { model: body.text_model, configId: body.text_config_id ?? undefined })
    const references = characterReferenceImages(char)
    const prompt = withReferenceIdentity(finalPrompt || characterImagePrompt(char, stylePrompt), references)
    try {
      if (references.length && !char.referenceImages) await db.update(schema.characters).set({ referenceImages: JSON.stringify(references) }).where(eq(schema.characters.id, cid))
      const genId = await generateImage({ characterId: cid, dramaId: char.dramaId, prompt, referenceImages: references, model: body.model, size: CHARACTER_IMAGE_SIZE, configId: body.config_id ?? ep.imageConfigId ?? undefined })
      results.push(genId)
    } catch {}
  }
  logTaskSuccess('CharacterImage', 'batch-generate', { episodeId: ep.id, requested: ids.length, started: results.length })
  return success(c, { count: results.length, ids: results })
})

export default app
