import { Hono } from 'hono'
import { z } from 'zod'
import { sqlite } from '../db/index.js'
import { musicPlanSchema, calculateCues, readMusicPlan } from '../services/music-cues.js'
import { badRequest, notFound, success } from '../utils/response.js'

const app = new Hono()
app.use('/:id/music-cues', async (c, next) => {
  if (
    !sqlite
      .prepare('SELECT 1 FROM episodes WHERE id = ? AND deleted_at IS NULL')
      .get(Number(c.req.param('id')))
  )
    return notFound(c, '剧集不存在')
  await next()
})
app.get('/:id/music-cues', (c) => success(c, readMusicPlan(Number(c.req.param('id')))))
app.put('/:id/music-cues', async (c) => {
  const parsed = z
    .object({ revision: z.number().int().min(0), plan: musicPlanSchema })
    .safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return badRequest(c, '请检查节拍参数、段长、落点和名称')
  const { plan, revision } = parsed.data
  try {
    calculateCues(plan)
  } catch (error) {
    return badRequest(c, (error as Error).message)
  }
  const id = Number(c.req.param('id'))
  const value = JSON.stringify(plan)
  const result =
    revision === 0
      ? sqlite
          .prepare(
            'INSERT INTO episode_music_plans (episode_id, plan, revision) VALUES (?, ?, 1) ON CONFLICT(episode_id) DO NOTHING',
          )
          .run(id, value)
      : sqlite
          .prepare(
            'UPDATE episode_music_plans SET plan = ?, revision = revision + 1 WHERE episode_id = ? AND revision = ?',
          )
          .run(value, id, revision)
  if (!result.changes) return c.json({ code: 409, message: '踩点表已在别处更新，请重新读取后编辑' }, 409)
  return success(c, readMusicPlan(id))
})
app.get('/:id/director-progress', (c) => {
  const row = sqlite
    .prepare('SELECT director_steps_done AS completed FROM episodes WHERE id = ? AND deleted_at IS NULL')
    .get(Number(c.req.param('id')))
  return row ? success(c, row) : notFound(c, '剧集不存在')
})

// Advance one reviewed step or reopen a previous step and its dependents.
app.put('/:id/director-progress', async (c) => {
  const count = z.number().int().min(0).max(9)
  const parsed = z
    .object({ previous: count, completed: count })
    .safeParse(await c.req.json().catch(() => null))
  if (!parsed.success || parsed.data.completed > parsed.data.previous + 1)
    return badRequest(c, '请按顺序确认各环节')
  const { previous, completed } = parsed.data
  const result = sqlite
    .prepare(
      'UPDATE episodes SET director_steps_done = ? WHERE id = ? AND deleted_at IS NULL AND director_steps_done = ?',
    )
    .run(completed, Number(c.req.param('id')), previous)
  if (!result.changes) return c.json({ code: 409, message: '流程进度已更新，请重新读取' }, 409)
  return success(c, { completed })
})
export default app
