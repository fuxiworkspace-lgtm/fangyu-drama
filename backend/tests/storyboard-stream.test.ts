import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Agent } from '@mastra/core/agent'
import { RequestContext } from '@mastra/core/request-context'
import { createTool } from '@mastra/core/tools'
import { createOpenAI } from '@ai-sdk/openai'
import { z } from 'zod'
import { runAgentRequest } from '../src/agents/run-agent.ts'

test('storyboard streaming consumes tool calls, executes tools and returns complete output', async () => {
  const requests: any[] = []
  const saved: string[] = []
  const mockFetch = async (_url: any, init: any) => {
    const body = JSON.parse(init.body)
    requests.push(body)
    const chunks = requests.length === 1
      ? [
          { id: 'c1', object: 'chat.completion.chunk', created: 1, model: 'mock', choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: 'call1', type: 'function', function: { name: 'save_storyboards', arguments: '{"description":"测试分镜"}' } }] }, finish_reason: null }] },
          { id: 'c1', object: 'chat.completion.chunk', created: 1, model: 'mock', choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
        ]
      : [
          { id: 'c2', object: 'chat.completion.chunk', created: 1, model: 'mock', choices: [{ index: 0, delta: { role: 'assistant', content: '完成' }, finish_reason: null }] },
          { id: 'c2', object: 'chat.completion.chunk', created: 1, model: 'mock', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
        ]
    return new Response(chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
  }
  const provider = createOpenAI({ apiKey: 'test', baseURL: 'http://localhost/v1', fetch: mockFetch as any })
  const agent = new Agent({ id:'test-storyboard', name:'test-storyboard', instructions:'Use the tool', model:provider.chat('mock'), tools:{ save_storyboards: createTool({ id:'save_storyboards', description:'Save', inputSchema:z.object({description:z.string()}), execute:async ({description}) => { saved.push(description); return {ok:true} } }) } })
  const result = await runAgentRequest(agent, 'storyboard_breaker', '拆分', new RequestContext())
  assert.equal(requests.length, 2)
  assert.ok(requests.every(r => r.stream === true))
  assert.deepEqual(saved, ['测试分镜'])
  assert.match(result.text, /完成/)
  assert.ok(result.toolCalls.length)
  assert.ok(result.toolResults.length)
})

test('stream failure is reported instead of success', async () => {
  const agent = { stream: async () => ({ getFullOutput: async () => ({error:new Error('断线')}) }) }
  await assert.rejects(runAgentRequest(agent as any, 'storyboard_breaker', '拆分', new RequestContext()), /断线/)
})
