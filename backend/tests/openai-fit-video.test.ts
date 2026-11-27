import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MiniMaxVideoAdapter } from '../src/services/adapters/minimax-video'
import { prepareOpenAiFitImages } from '../src/services/openai-fit-images'
const adapter = new MiniMaxVideoAdapter()
const fit = { provider: 'minimax', baseUrl: 'https://openai.fit/v1/', apiKey: 'test-key', model: 'MiniMax-H3' }
test('one and multiple images use the documented reference image format', () => {
  const imgs = ['https://example.com/a.png', 'https://example.com/b.png']
  const req = adapter.buildGenerateRequest(fit, { id: 1, prompt: '镜头推进', referenceImageUrls: JSON.stringify(imgs), duration: 10, aspectRatio: '9:16', resolution: '768P' })
  assert.equal(req.url, 'https://openai.fit/v1/videos')
  assert.deepEqual(req.body, { model: 'MiniMax-H3', prompt: '镜头推进', image_urls: imgs, ratio: '9:16', resolution: '768P', seconds: 10 })
  const one = adapter.buildGenerateRequest(fit, { id: 1, prompt: '镜头推进', referenceImageUrls: JSON.stringify([imgs[0]]) })
  assert.deepEqual(one.body.image_urls, [imgs[0]])
  assert.equal(adapter.buildPollRequest(fit, 'task/123').url, 'https://openai.fit/v1/videos/task%2F123')
  assert.deepEqual(adapter.parseGenerateResponse({ id: 'task-1', status: 'queued' }), { isAsync: true, taskId: 'task-1' })
  assert.equal(adapter.parsePollResponse({ status: 'completed' }).status, 'completed')
})
test('480p resolution is forwarded as 480P without changing the model', () => {
  const req = adapter.buildGenerateRequest({ ...fit, model: 'minimax H3' }, { id: 1, prompt: '镜头推进', resolution: '480p', duration: 10 })
  assert.equal(req.body.resolution, '480P')
  assert.equal(req.body.model, 'minimax H3')
})
test('768P remains 768P for a model requiring that resolution', () => {
  const req = adapter.buildGenerateRequest({ ...fit, model: 'minimax-h3-768-vega' }, { id: 1, prompt: '镜头推进', resolution: '768p', duration: 10 })
  assert.equal(req.body.resolution, '768P')
  assert.equal(req.body.model, 'minimax-h3-768-vega')
})
test('selected provider model and multiple media pass through unchanged', () => {
  const req = adapter.buildGenerateRequest({ ...fit, model: 'vendor-model' }, { id: 1, prompt: '镜头推进', firstFrameUrl: 'https://example.com/start.png', referenceImageUrls: JSON.stringify(['https://example.com/a.png','https://example.com/b.png']), referenceAudioUrls: JSON.stringify(['https://example.com/a.mp3']), duration: 12 })
  assert.equal(req.body.model, 'vendor-model')
  assert.deepEqual(req.body.image_urls, ['https://example.com/a.png','https://example.com/b.png'])
  assert.deepEqual(req.body.audio_urls, ['https://example.com/a.mp3'])
  assert.equal(req.body.image_url, 'https://example.com/start.png')
  assert.equal(req.body.reference_type, 'first_frame')
})
test('local image upload is sent only to openai.fit', async () => {
  const calls: any[] = []
  const mock = (async (url: any, opts: any) => { calls.push({ url, opts }); return new Response(JSON.stringify({ url: 'https://openai.fit/media/123' }), { status: 200 }) }) as typeof fetch
  const links = await prepareOpenAiFitImages(['data:image/png;base64,YQ==', 'https://example.com/a.png'], 'secret', mock)
  assert.deepEqual(links, ['https://openai.fit/media/123', 'https://example.com/a.png'])
  assert.equal(calls[0].url, 'https://openai.fit/v1/uploads')
  assert.deepEqual(JSON.parse(calls[0].opts.body), { data_url: 'data:image/png;base64,YQ==' })
})
test('other MiniMax providers retain their native endpoint', () => {
  const req = adapter.buildGenerateRequest({ ...fit, baseUrl: 'https://api.minimaxi.com' }, { id: 1, prompt: '镜头推进' })
  assert.equal(req.url, 'https://api.minimaxi.com/v2/video_generation')
  assert.ok(Array.isArray(req.body.content))
})
