import type { Agent } from '@mastra/core/agent'
import type { RequestContext } from '@mastra/core/request-context'

export async function runAgentRequest(agent: Agent, agentType: string, message: string, requestContext: RequestContext<any>) {
  const messages = [{ role: 'user' as const, content: message }]
  if (agentType !== 'storyboard_breaker') {
    const result = await agent.generate(messages, { maxSteps: 20, requestContext })
    if (result.error) throw result.error
    return result
  }
  const controller = new AbortController()
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  let maxTimer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    const stop = (reason: string) => {
      reject(new Error(reason))
      controller.abort()
    }
    const resetIdle = () => {
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = setTimeout(() => stop('分镜拆解长时间没有新的进展，请检查文本模型服务后重试'), 600_000)
    }
    requestContext.set('storyboardProgress', resetIdle)
    resetIdle()
    maxTimer = setTimeout(() => stop('分镜拆解超过最长等待时间，请检查已保存的草稿'), 3_600_000)
  })
  let result
  try {
    result = await Promise.race([(async () => (await agent.stream(messages, { maxSteps: 40, requestContext, abortSignal: controller.signal })).getFullOutput())(), timeout])
  } finally {
    if (idleTimer) clearTimeout(idleTimer)
    if (maxTimer) clearTimeout(maxTimer)
    requestContext.set('storyboardProgress', undefined)
  }
  if (result.error) throw result.error
  return result
}
