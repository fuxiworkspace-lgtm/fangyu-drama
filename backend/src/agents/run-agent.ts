import type { Agent } from '@mastra/core/agent'
import type { RequestContext } from '@mastra/core/request-context'

export async function runAgentRequest(agent: Agent, agentType: string, message: string, requestContext: RequestContext<any>) {
  const messages = [{ role: 'user' as const, content: message }]
  const result = agentType === 'storyboard_breaker'
    ? await (await agent.stream(messages, { maxSteps: 20, requestContext })).getFullOutput()
    : await agent.generate(messages, { maxSteps: 20, requestContext })
  if (result.error) throw result.error
  return result
}
