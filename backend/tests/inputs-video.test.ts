import { test } from 'node:test'
import assert from 'node:assert/strict'
import { InputsVideoAdapter } from '../src/services/adapters/inputs-video.ts'
import { getVideoAdapter } from '../src/services/adapters/registry.ts'

const adapter = new InputsVideoAdapter()
const config = { provider:'video_inputs', baseUrl:'https://example.test/v1', apiKey:'test', model:'seedance-2.0-mini' }
test('generic inputs protocol preserves model and encodes image audio video reference inputs', () => {
  const req = adapter.buildGenerateRequest(config, {id:1, prompt:'海边日落', aspectRatio:'16:9',resolution:'480p',duration:4,referenceImageUrls:JSON.stringify(['https://example.test/img.png']),referenceAudioUrls:JSON.stringify(['https://example.test/voice.mp3']),referenceVideoUrls:JSON.stringify(['https://example.test/ref.mp4'])})
  assert.equal(req.url,'https://example.test/v1/videos')
  assert.equal(req.method,'POST')
  assert.equal(req.headers.Authorization,'Bearer test')
  assert.deepEqual(req.body,{model:'seedance-2.0-mini',prompt:'海边日落',aspect_ratio:'16:9',resolution:'480p',seconds:4,inputs:[{kind:'image',role:'reference',url:'https://example.test/img.png'},{kind:'video',role:'reference',url:'https://example.test/ref.mp4'},{kind:'audio',role:'reference',url:'https://example.test/voice.mp3'}]})
  assert.equal(adapter.buildPollRequest(config,'task/1').url,'https://example.test/v1/videos/task%2F1')
  assert.deepEqual(adapter.parseGenerateResponse({id:'task1'}),{isAsync:true,taskId:'task1'})
  assert.equal(adapter.parsePollResponse({status:'completed'}).status,'completed')
  assert.equal(adapter.parsePollResponse({status:'cancelled'}).status,'failed')
})
test('unconfirmed unsupported formats fail clearly rather than being silently dropped', () => {
  assert.throws(() => adapter.buildGenerateRequest(config,{id:1,firstFrameUrl:'https://example.test/image.png'}), /首尾帧/)
  assert.throws(() => adapter.buildGenerateRequest(config,{id:1,referenceImageUrls:JSON.stringify(['data:image/png;base64,YQ=='])}), /公网 URL/)
  assert.throws(() => adapter.parseGenerateResponse({}), /task_id/)
  assert.equal(getVideoAdapter('video_inputs').provider,'video_inputs')
})
test('optional preset is passed through without being forced on other providers', () => {
  assert.equal(adapter.buildGenerateRequest({...config,videoPreset:'discount'}, {id:1,prompt:'test'}).body.preset, 'discount')
  assert.equal(adapter.buildGenerateRequest(config, {id:1,prompt:'test'}).body.preset, undefined)
})
test('openai.fit OvO uses content roles for character references and supports exclusive first frame', () => {
  const fit = {...config, baseUrl:'https://openai.fit/v1', model:'seedance 2.0 mini-OvO'}
  const image = 'https://example.test/character.png', audio = 'https://example.test/voice.wav'
  const body = adapter.buildGenerateRequest(fit, {id:1,prompt:'角色说话',referenceImageUrls:JSON.stringify([image]),referenceAudioUrls:JSON.stringify([audio])}).body
  assert.deepEqual(body.content, [
    {type:'text',text:'角色说话'},
    {type:'image_url',image_url:{url:image},role:'reference_image'},
    {type:'audio_url',audio_url:{url:audio},role:'reference_audio'},
  ])
  assert.equal(body.inputs, undefined)
  const first = adapter.buildGenerateRequest(fit,{id:1,prompt:'继续',firstFrameUrl:image}).body
  assert.deepEqual(first.content[1],{type:'image_url',image_url:{url:image},role:'first_frame'})
  assert.throws(() => adapter.buildGenerateRequest(fit,{id:1,firstFrameUrl:image,referenceImageUrls:JSON.stringify([image])}), /不能与参考/)
  assert.throws(() => adapter.buildGenerateRequest(fit,{id:1,lastFrameUrl:image}), /仅开放首帧/)
})
