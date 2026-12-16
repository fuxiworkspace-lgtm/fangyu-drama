import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RequestContext } from '@mastra/core/request-context'
import { runAgentRequest } from '../src/agents/run-agent.js'

test('saved batches reset the idle timeout; a stalled request is aborted', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const context = new RequestContext<any>()
  let signal!: AbortSignal
  const agent = { stream: async (_messages: any, options: any) => {
    signal = options.abortSignal
    return { getFullOutput: () => new Promise(() => {}) }
  } }
  const pending = runAgentRequest(agent as any, 'storyboard_breaker', 'test', context)
  await Promise.resolve()
  t.mock.timers.tick(1_790_000)
  assert.equal(signal.aborted, false)
  context.get('storyboardProgress')()
  t.mock.timers.tick(1_790_000)
  assert.equal(signal.aborted, false)
  const rejected = assert.rejects(pending, /没有新的进展/)
  t.mock.timers.tick(10_000)
  await rejected
  assert.equal(signal.aborted, true)
})
