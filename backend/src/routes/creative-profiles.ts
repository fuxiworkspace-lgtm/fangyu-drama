import { Hono } from 'hono'
import { sqlite } from '../db/index.js'
import { DEFAULT_PROMPTS, validAgentTypes } from '../agents/index.js'
import { loadAgentPromptFile } from '../agents/prompts.js'
import { skillsManagerWorkspace } from '../agents/skills.js'
import { success, badRequest, notFound } from '../utils/response.js'
import { getDefaultGuide, validGuide, type CreativeModule } from '../services/creative-profiles.js'

const app = new Hono()
const row = (id: number) => sqlite.prepare('SELECT * FROM creative_profiles WHERE id = ?').get(id) as { id: number; name: string; modules: string; guide: string } | undefined
const belongs = (id: string, type: string) => {
  const prefix = type.replace(/_/g, '-')
  return id === prefix || id.startsWith(prefix + '/')
}
async function defaults() {
  const modules: Record<string, CreativeModule> = {}
  const metas = await skillsManagerWorkspace.skills?.list() || []
  for (const type of validAgentTypes) {
    const prompt = await loadAgentPromptFile(type)
    const skills: CreativeModule['skills'] = []
    for (const meta of metas) {
      const id = meta.path.replace(/^skills\//, '')
      if (!belongs(id, type)) continue
      const content = await skillsManagerWorkspace.filesystem!.readFile(`skills/${id}/SKILL.md`, { encoding: 'utf-8' })
      skills.push({ id, name: meta.name, content: String(content) })
    }
    modules[type] = { prompt: prompt?.instructions || DEFAULT_PROMPTS[type].instructions, skills }
  }
  return modules
}
// Opt-in snapshot: custom directors keep their edited modules; default agents do not load this namespace.
const heritageSkills: Record<string, string[]> = {
  script_rewriter: ['craft-story', 'material-dramaturgy'],
  extractor: ['silhouette-continuity'],
  storyboard_breaker: ['shot-handoff', 'music-cues'],
  prompt_generator: ['generation-handoff'],
}

async function addHeritageSkills(modules: Record<string, CreativeModule>) {
  for (const [agent, names] of Object.entries(heritageSkills)) {
    for (const name of names) {
      const id = `heritage-director/${name}`
      const content = String(await skillsManagerWorkspace.filesystem!.readFile(`skills/${id}/SKILL.md`, { encoding: 'utf-8' }))
      const heading = content.match(/^# (.+)$/m)?.[1] || name
      modules[agent].skills.push({ id, name: heading, content })
    }
  }
}
app.get('/', c => success(c, sqlite.prepare('SELECT id, name FROM creative_profiles ORDER BY id').all()))
app.get('/default/guide', c => success(c, getDefaultGuide()))
app.put('/default/guide', async c => {
  const guide = await c.req.json()
  if (!validGuide(guide)) return badRequest(c, '创作说明书格式无效')
  sqlite.prepare('INSERT INTO creative_default_guide (id, guide) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET guide = excluded.guide').run(JSON.stringify(guide))
  return success(c, guide)
})
app.get('/:id', c => {
  const item = row(Number(c.req.param('id')))
  return item ? success(c, { ...item, modules: JSON.parse(item.modules), guide: JSON.parse(item.guide || '{}') }) : notFound(c, '创作角色不存在')
})
app.post('/', async c => {
  const body = await c.req.json()
  const name = String(body.name || '').trim()
  if (!name || name.length > 80) return badRequest(c, '请输入不超过 80 字的角色名称')
  if (body.template && (body.template !== 'heritage-director' || body.source_id)) return badRequest(c, '创作模板或来源组合无效')
  const source = body.source_id ? row(Number(body.source_id)) : null
  if (body.source_id && !source) return badRequest(c, '来源角色不存在')
  const modules = source ? JSON.parse(source.modules) : await defaults()
  const ts = new Date().toISOString()
  const guide = source ? JSON.parse(source.guide || '{}') : getDefaultGuide()
  if (body.template === 'heritage-director') {
    await addHeritageSkills(modules)
    Object.assign(guide, {
      genre: '非遗器物、剪纸灯影与跨材质叙事漫剧',
      narrative: '工艺和参考拉片→定题命名→剧本节拍→定妆→分镜→限时分段与音乐→关键试片→剪辑核验',
      camera: '固定轮廓与视线；换承载面时让动作和受光关系改变。',
      requirements: '明确真实工艺与幻想的分界。沿用项目片长和实际模型上限。依据本集踩点表安排配乐、拟音和静默。',
    })
  }
  const result = sqlite.prepare('INSERT INTO creative_profiles (name, modules, guide, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(name, JSON.stringify(modules), JSON.stringify(guide), ts, ts)
  return success(c, { id: Number(result.lastInsertRowid), name, modules, guide })
})
app.put('/:id', async c => {
  const id = Number(c.req.param('id'))
  const item = row(id)
  if (!item) return notFound(c, '创作角色不存在')
  const body = await c.req.json()
  const name = body.name === undefined ? item.name : String(body.name).trim()
  if (!name || name.length > 80) return badRequest(c, '请输入不超过 80 字的角色名称')
  const modules = body.modules === undefined ? JSON.parse(item.modules) : body.modules
  const guide = body.guide === undefined ? JSON.parse(item.guide || '{}') : body.guide
  if (!validGuide(guide)) return badRequest(c, '创作说明书格式无效')
  if (!modules || validAgentTypes.some(type => !modules[type] || typeof modules[type].prompt !== 'string' || !modules[type].prompt.trim() || !Array.isArray(modules[type].skills) || modules[type].skills.some((s: any) => typeof s.id !== 'string' || typeof s.name !== 'string' || typeof s.content !== 'string'))) return badRequest(c, '角色模块配置不完整')
  sqlite.prepare('UPDATE creative_profiles SET name = ?, modules = ?, guide = ?, updated_at = ? WHERE id = ?').run(name, JSON.stringify(modules), JSON.stringify(guide), new Date().toISOString(), id)
  return success(c, { id, name, modules, guide })
})
app.get('/project/:id/selection', c => {
  const dramaId = Number(c.req.param('id'))
  const selection = sqlite.prepare('SELECT profile_id FROM drama_creative_profiles WHERE drama_id = ?').get(dramaId) as { profile_id: number } | undefined
  return success(c, { profile_id: selection?.profile_id ?? null })
})
app.put('/project/:id/selection', async c => {
  const dramaId = Number(c.req.param('id'))
  if (!sqlite.prepare('SELECT id FROM dramas WHERE id = ? AND deleted_at IS NULL').get(dramaId)) return notFound(c, '项目不存在')
  const body = await c.req.json()
  if (body.profile_id == null) sqlite.prepare('DELETE FROM drama_creative_profiles WHERE drama_id = ?').run(dramaId)
  else {
    const id = Number(body.profile_id)
    if (!Number.isInteger(id) || !row(id)) return badRequest(c, '创作角色不存在')
    sqlite.prepare('INSERT INTO drama_creative_profiles (drama_id, profile_id) VALUES (?, ?) ON CONFLICT(drama_id) DO UPDATE SET profile_id = excluded.profile_id').run(dramaId, id)
  }
  return success(c, { profile_id: body.profile_id ?? null })
})
export default app
