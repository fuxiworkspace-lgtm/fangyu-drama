import type { Agent } from '@mastra/core/agent'
import type { RequestContext } from '@mastra/core/request-context'

export async function runAgentRequest(agent: Agent, agentType: string, message: string, requestContext: RequestContext<any>, cancelSignal?: AbortSignal) {
  const messages = [{ role: 'user' as const, content: message }]
  if (agentType !== 'storyboard_breaker') {
    const result = await agent.generate(messages, { maxSteps: 20, requestContext })
    if (result.error) throw result.error
    return result
  }
  const controller = new AbortController()
  if (cancelSignal?.aborted) throw new Error('已停止分镜生成')
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  let maxTimer: ReturnType<typeof setTimeout> | undefined
  let onCancel: (() => void) | undefined
  const timeout = new Promise<never>((_, reject) => {
    const stop = (reason: string) => {
      reject(new Error(reason))
      controller.abort()
    }
    onCancel = () => stop('已停止分镜生成')
    cancelSignal?.addEventListener('abort', onCancel, { once: true })
    const resetIdle = () => {
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = setTimeout(() => stop('分镜拆解连续 30 分钟没有新的进展，请检查文本模型服务后重试'), 1_800_000)
    }
    requestContext.set('storyboardProgress', resetIdle)
    resetIdle()
    maxTimer = setTimeout(() => stop('分镜拆解超过 3 小时，请检查已保存的草稿'), 10_800_000)
  })
  let result
  try {
    result = await Promise.race([(async () => (await agent.stream(messages, { maxSteps: 40, requestContext, abortSignal: controller.signal })).getFullOutput())(), timeout])
  } finally {
    if (idleTimer) clearTimeout(idleTimer)
    if (maxTimer) clearTimeout(maxTimer)
    if (onCancel) cancelSignal?.removeEventListener('abort', onCancel)
    requestContext.set('storyboardProgress', undefined)
  }
  if (result.error) throw result.error
  return result
}
