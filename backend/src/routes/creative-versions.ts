import { Hono } from 'hono'
import { sqlite } from '../db/index.js'
import { applyVersion, listVersions } from '../services/creative-versions.js'
import { success, badRequest, notFound } from '../utils/response.js'
const app = new Hono()
app.get('/:episodeId', c => {
  const episodeId = Number(c.req.param('episodeId'))
  const kind = c.req.query('kind')
  if (kind !== 'script' && kind !== 'storyboard') return badRequest(c, '无效的版本类型')
  if (!sqlite.prepare('SELECT id FROM episodes WHERE id = ? AND deleted_at IS NULL').get(episodeId)) return notFound(c, '剧集不存在')
  return success(c, listVersions(episodeId, kind))
})
app.post('/:episodeId/:versionId/apply', async c => {
  try { const body = await c.req.json().catch(() => ({})); applyVersion(Number(c.req.param('versionId')), Number(c.req.param('episodeId')), { allowIncomplete: body.allow_incomplete === true, allowChangedBaseline: body.allow_changed_baseline === true }); return success(c) }
  catch (e) { return badRequest(c, (e as Error).message) }
})
export default app
