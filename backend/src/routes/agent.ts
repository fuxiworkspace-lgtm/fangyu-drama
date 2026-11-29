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
import { createDraft, finishDraft, storyboardDraftCount } from '../services/creative-versions.js'

const app = new Hono()
// 同一集的拆分会替换旧分镜；跨标签页也只能同时执行一个拆分请求。
const activeStoryboardEpisodes = new Set<string>()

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

  const draftId = body.preview === true && ['script_rewriter', 'storyboard_breaker'].includes(agentType) ? createDraft(episode_id, agentType === 'script_rewriter' ? 'script' : 'storyboard') : undefined
  const requestContext = buildAgentRequestContext({
    episodeId: episode_id,
    dramaId: drama_id,
    modelOverride: body.model || undefined,
    textConfigId: body.config_id || undefined,
    draftId,
  })

  const startTime = performance.now()
  const storyboardKey = String(Number(episode_id))
  if (agentType === 'storyboard_breaker') {
    if (activeStoryboardEpisodes.has(storyboardKey)) return badRequest(c, '当前集已有分镜拆分任务正在运行，请等待完成，不要重复提交')
    activeStoryboardEpisodes.add(storyboardKey)
  }

  try {
    let result
    try {
      result = await runAgentRequest(agent, agentType, message, requestContext)
    } catch (error: any) {
      // Only retry an empty preview on an explicitly transient provider failure.
      // Never retry timeouts: the aborted provider may still be winding down.
      const status = Number(error?.statusCode ?? error?.status ?? error?.cause?.statusCode)
      const transient = [429, 500, 502, 503, 504].includes(status) || /ECONNRESET|EAI_AGAIN|ETIMEDOUT/i.test(String(error?.code || error?.cause?.code || ''))
      if (agentType !== 'storyboard_breaker' || !draftId || storyboardDraftCount(draftId) || !transient) throw error
      logTaskProgress('Agent', 'storyboard-retry', { episodeId: episode_id, status: status || undefined })
      await new Promise(resolve => setTimeout(resolve, 2000))
      result = await runAgentRequest(agent, agentType, message, requestContext)
    }
    if (draftId) {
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
    if (agentType === 'storyboard_breaker') activeStoryboardEpisodes.delete(storyboardKey)
  }
})

// GET /agent/:type/debug
app.get('/:type/debug', async (c) => {
  const agentType = c.req.param('type')
  if (!validAgentTypes.includes(agentType)) return badRequest(c, '无效的 Agent 类型')
  return success(c, { agent_type: agentType, valid: true })
})

export default app
