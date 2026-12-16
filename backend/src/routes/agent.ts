/**
 * Agent 聊天路由 — 非流式版本
 */
import { Hono } from 'hono'
import { validAgentTypes } from '../agents/index.js'
import { buildAgentRequestContext } from '../agents/context.js'
import { mastra } from '../mastra/index.js'
import { runAgentRequest } from '../agents/run-agent.js'
import { success, badRequest } from '../utils/response.js'
import { logTaskError, logTaskPayload, logTaskProgress, logTaskStart, logTaskSuccess } from '../utils/task-logger.js'
import { sqlite } from '../db/index.js'
import { createDraft, createStoryboardContinuation, finishDraft, storyboardDraftCount } from '../services/creative-versions.js'
import { activeStoryboardEpisodes, storyboardAbortControllers } from '../services/storyboard-active.js'

const app = new Hono()
// 同一集的拆分会替换旧分镜；跨标签页也只能同时执行一个拆分请求。

// 任务状态由进程内锁确认；草稿在重启后可能仍标为 generating。
app.get('/storyboard_breaker/status', c => {
  const episodeId = Number(c.req.query('episode_id'))
  if (!Number.isSafeInteger(episodeId) || episodeId <= 0) return badRequest(c, '无效的剧集')
  const active = activeStoryboardEpisodes.has(String(episodeId))
  const row = sqlite.prepare("SELECT id,state,payload,updated_at,created_at FROM creative_versions WHERE episode_id=? AND kind='storyboard' ORDER BY id DESC LIMIT 1").get(episodeId) as any
  if (!row) return success(c, { active, draft: null })
  const payload = JSON.parse(row.payload)
  const shots = payload.shots
  const maxDuration = payload.max_duration || (Array.isArray(shots) && shots.some((s: any) => Number(s.duration) > 15) ? 30 : 15)
  return success(c, { active, draft: { id: row.id, state: row.state === 'generating' && !active ? 'interrupted' : row.state, count: Array.isArray(shots) ? shots.length : 0, max_duration: maxDuration, updated_at: row.updated_at, created_at: row.created_at } })
})
app.post('/storyboard_breaker/cancel', async c => {
  const body = await c.req.json().catch(() => ({}))
  const episodeId = Number(body.episode_id)
  if (!Number.isSafeInteger(episodeId) || episodeId <= 0) return badRequest(c, '无效的剧集')
  const controller = storyboardAbortControllers.get(String(episodeId))
  if (!controller) return badRequest(c, '当前没有运行中的分镜任务')
  controller.abort()
  return success(c, { stopping: true })
})

// Mastra v1.17 的 ToolCallChunk / ToolResultChunk 结构：
// { type: 'tool-call', payload: { toolCallId, toolName, args } }
// { type: 'tool-result', payload: { toolCallId, toolName, result, isError } }
function normalizeToolName(entry: any) {
  return entry?.payload?.toolName
    || entry?.toolName
    || entry?.tool?.toolName
    || entry?.tool?.id
    || entry?.name
    || entry?.type
    || null
}

function normalizeToolResult(entry: any) {
  const result = entry?.payload?.result ?? entry?.result ?? entry?.payload?.output ?? entry?.output ?? entry?.data ?? null
  return typeof result === 'string' ? result : JSON.stringify(result)
}

// POST /agent/:type/chat — 非流式 Agent 对话
app.post('/:type/chat', async (c) => {
  const agentType = c.req.param('type')
  if (!validAgentTypes.includes(agentType)) {
    return badRequest(c, `无效的 Agent 类型：${agentType}`)
  }

  const body = await c.req.json()
  const { message, drama_id, episode_id } = body

  logTaskStart('Agent', agentType, {
    dramaId: drama_id,
    episodeId: episode_id,
    message,
  })
  logTaskPayload('Agent', `${agentType} input`, body)

  if (!episode_id || !drama_id) {
    logTaskError('Agent', agentType, { reason: 'missing drama_id or episode_id' })
    return badRequest(c, '需要 drama_id 与 episode_id')
  }
  if (!sqlite.prepare('SELECT id FROM episodes WHERE id = ? AND drama_id = ? AND deleted_at IS NULL').get(episode_id, drama_id)) return badRequest(c, '剧集不属于当前项目')

  const agent = mastra.getAgent(agentType)
  if (!agent) {
    logTaskError('Agent', agentType, { reason: 'agent not found' })
    return badRequest(c, 'Agent 不存在')
  }

  if (agentType === 'storyboard_breaker' && activeStoryboardEpisodes.has(String(Number(episode_id)))) return badRequest(c, '当前集已有分镜拆分任务正在运行，请等待完成，不要重复提交')

  let draftId: number | undefined
  let resumeCount = 0
  let maxDuration = body.max_duration == null ? 15 : Number(body.max_duration)
  if (agentType === 'storyboard_breaker' && ![15, 30].includes(maxDuration)) return badRequest(c, '分镜时长上限只能选择 15 秒或 30 秒')
  try {
    if (body.resume_draft_id != null) {
      const sourceId = Number(body.resume_draft_id)
      if (agentType !== 'storyboard_breaker' || body.preview !== true || !Number.isSafeInteger(sourceId) || sourceId <= 0) return badRequest(c, '无效的续写草稿')
      const resumed = createStoryboardContinuation(Number(episode_id), sourceId)
      draftId = resumed.id; resumeCount = resumed.count; maxDuration = resumed.maxDuration
    } else if (body.preview === true && ['script_rewriter', 'storyboard_breaker'].includes(agentType)) draftId = createDraft(episode_id, agentType === 'script_rewriter' ? 'script' : 'storyboard', agentType === 'storyboard_breaker' ? maxDuration : undefined)
  } catch (error: any) { return badRequest(c, error.message || '无法创建分镜草稿') }
  const requestContext = buildAgentRequestContext({
    episodeId: episode_id,
    dramaId: drama_id,
    modelOverride: body.model || undefined,
    textConfigId: body.config_id || undefined,
    draftId,
  })
  if (resumeCount) requestContext.set('storyboardResumeCount' as never, resumeCount as never)
  if (agentType === 'storyboard_breaker') requestContext.set('storyboardMaxDuration' as never, maxDuration as never)
  const agentMessage = resumeCount ? `${message}\n\n本次是续写未完成的草稿：调用 read_storyboard_context 获取 continuation_storyboards，保留原有 1 至 ${resumeCount} 号分镜，从第 ${resumeCount + 1} 号按剧本顺序继续，直至剧本结束，不要重新生成或替换已有分镜。` : message

  const startTime = performance.now()
  const storyboardKey = String(Number(episode_id))
  const stopController = agentType === 'storyboard_breaker' ? new AbortController() : undefined
  if (agentType === 'storyboard_breaker') {
    if (activeStoryboardEpisodes.has(storyboardKey)) return badRequest(c, '当前集已有分镜拆分任务正在运行，请等待完成，不要重复提交')
    activeStoryboardEpisodes.add(storyboardKey)
    storyboardAbortControllers.set(storyboardKey, stopController!)
  }

  try {
    let result
    try {
      result = await runAgentRequest(agent, agentType, agentMessage, requestContext, stopController?.signal)
    } catch (error: any) {
      // Only retry an empty preview on an explicitly transient provider failure.
      // Never retry timeouts: the aborted provider may still be winding down.
      const status = Number(error?.statusCode ?? error?.status ?? error?.cause?.statusCode)
      const transient = [429, 500, 502, 503, 504].includes(status) || /ECONNRESET|EAI_AGAIN|ETIMEDOUT/i.test(String(error?.code || error?.cause?.code || ''))
      if (agentType !== 'storyboard_breaker' || !draftId || storyboardDraftCount(draftId) || !transient) throw error
      logTaskProgress('Agent', 'storyboard-retry', { episodeId: episode_id, status: status || undefined })
      await new Promise(resolve => setTimeout(resolve, 2000))
      result = await runAgentRequest(agent, agentType, agentMessage, requestContext, stopController?.signal)
    }
    if (draftId) {
      if (resumeCount && !Number(requestContext.get('storyboardSavedCount') || 0)) throw new Error('本次续写没有保存新的分镜')
      if (!finishDraft(draftId, (result as any).finishReason !== 'length')) {
        const count = agentType === 'storyboard_breaker' ? storyboardDraftCount(draftId) : 0
        return badRequest(c, count ? `生成未完成，已保留 ${count} 个未完成分镜，可在「草稿与历史」中查看；正式内容未改变。` : '生成未完成或没有保存结果，正式内容未改变，请重试')
      }
    } else if (agentType === 'storyboard_breaker') {
      const count = sqlite.prepare('SELECT COUNT(*) AS n FROM storyboards WHERE episode_id = ? AND deleted_at IS NULL').get(episode_id) as { n: number }
      if (!count.n || !Number(requestContext.get('storyboardSavedCount') || 0)) throw new Error('模型请求已结束，但本次没有保存任何分镜。请检查文本模型的工具调用能力后重试。')
    }

    const elapsed = ((performance.now() - startTime) / 1000).toFixed(1)
    logTaskSuccess('Agent', agentType, { elapsedSeconds: elapsed })

    // 收集所有 tool calls 和 results
    const toolCalls = result.toolCalls || []
    const toolResults = result.toolResults || []
    const normalizedToolCalls = toolCalls.map((tc: any) => ({
      toolName: normalizeToolName(tc),
      args: tc?.payload?.args ?? tc?.args ?? tc?.input ?? null,
    }))
    const normalizedToolResults = toolResults.map((tr: any) => ({
      toolName: normalizeToolName(tr),
      result: normalizeToolResult(tr),
    }))

    logTaskProgress('Agent', 'tool-summary', {
      agentType,
      toolCalls: normalizedToolCalls.map((tc: any) => tc.toolName),
      toolResults: normalizedToolResults.map((tr: any) => tr.toolName),
    })
    logTaskPayload('Agent', `${agentType} tool-results`, normalizedToolResults)

    return success(c, {
      type: 'done',
      text: result.text || '',
      toolCalls: normalizedToolCalls,
      toolResults: normalizedToolResults,
      draft_id: draftId,
    })
  } catch (err: any) {
    const partialCount = draftId && agentType === 'storyboard_breaker' ? storyboardDraftCount(draftId) : 0
    if (draftId) finishDraft(draftId, false)
    const elapsed = ((performance.now() - startTime) / 1000).toFixed(1)
    logTaskError('Agent', agentType, { elapsedSeconds: elapsed, error: err.message })
    console.error(err.stack || err)
    const reason = err.message || 'Agent 执行失败'
    return badRequest(c, partialCount ? `${reason}。已保留 ${partialCount} 个未完成分镜，可在「草稿与历史」中查看；正式内容未改变。` : reason)
  } finally {
    if (agentType === 'storyboard_breaker') { activeStoryboardEpisodes.delete(storyboardKey); storyboardAbortControllers.delete(storyboardKey) }
  }
})

// GET /agent/:type/debug
app.get('/:type/debug', async (c) => {
  const agentType = c.req.param('type')
  if (!validAgentTypes.includes(agentType)) return badRequest(c, '无效的 Agent 类型')
  return success(c, { agent_type: agentType, valid: true })
})

export default app
