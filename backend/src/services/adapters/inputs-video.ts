import type { AIConfig, VideoGenerationRecord, VideoGenResponse, VideoPollResponse, VideoProviderAdapter, ProviderRequest } from './types'
import { joinProviderUrl } from './url'
import { isOpenAiFitUrl } from '../openai-fit-images'

// 通用 /v1/videos + inputs 协议；具体站点的模型名称、限制与音画能力以其文档为准。
export const INPUTS_VIDEO_PROVIDER = 'video_inputs'
const urls = (raw?: string | null): string[] => {
  if (!raw) return []
  const parsed = JSON.parse(raw)
  if (!Array.isArray(parsed) || parsed.some(x => typeof x !== 'string' || !/^https?:\/\//i.test(x))) throw new Error('参考素材需要可供服务商访问的公网 URL')
  return parsed
}

export class InputsVideoAdapter implements VideoProviderAdapter {
  provider = INPUTS_VIDEO_PROVIDER
  buildGenerateRequest(config: AIConfig, record: VideoGenerationRecord): ProviderRequest {
    const model = record.model || config.model
    if (!model) throw new Error('请填写服务商提供的视频模型 ID')
    const fitOvo = isOpenAiFitUrl(config.baseUrl) && /^seedance 2\.0 (mini|fast)-OvO(?:-Pack)?$/i.test(model)
    if (fitOvo) {
      const images = urls(record.referenceImageUrls), videos = urls(record.referenceVideoUrls), audios = urls(record.referenceAudioUrls)
      const first = record.firstFrameUrl || record.imageUrl
      if (record.lastFrameUrl) throw new Error('当前 OvO 模型接口仅开放首帧，暂不支持尾帧')
      if (record.referenceFileUrl || record.referenceLinkUrl) throw new Error('当前模型不支持文件或网页参数')
      if (first && !/^https?:\/\//i.test(first)) throw new Error('首帧需要可供服务商访问的公网 URL')
      if (first && (images.length || videos.length || audios.length)) throw new Error('当前模型的首帧不能与参考图片、视频或音频同时使用')
      const content: Record<string, unknown>[] = [{ type: 'text', text: record.prompt || '' }]
      if (first) content.push({ type: 'image_url', image_url: { url: first }, role: 'first_frame' })
      for (const [kind, items] of [['image', images], ['video', videos], ['audio', audios]] as const) {
        for (const url of items) content.push({ type: `${kind}_url`, [`${kind}_url`]: { url }, role: `reference_${kind}` })
      }
      const body: Record<string, unknown> = { model, prompt: record.prompt || '', content, ratio: record.aspectRatio || '16:9', seconds: record.duration || 4 }
      if (config.videoPreset) body.preset = config.videoPreset
      return { url: joinProviderUrl(config.baseUrl, '/v1', '/videos'), method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` }, body }
    }
    if (record.firstFrameUrl || record.lastFrameUrl || record.imageUrl || record.referenceFileUrl || record.referenceLinkUrl) throw new Error('当前视频协议的首尾帧、文件或网页参数尚未配置，请使用参考素材模式')
    const images=urls(record.referenceImageUrls), videos=urls(record.referenceVideoUrls), audios=urls(record.referenceAudioUrls)
    const inputs = [...images.map(url=>({kind:'image',role:'reference',url})),...videos.map(url=>({kind:'video',role:'reference',url})),...audios.map(url=>({kind:'audio',role:'reference',url}))]
    const body: Record<string, unknown> = {model, prompt:record.prompt || '', aspect_ratio:record.aspectRatio || '16:9', resolution:record.resolution || '480p', seconds:record.duration || 4}
    if (inputs.length) body.inputs=inputs
    if (config.videoPreset) body.preset=config.videoPreset
    return {url:joinProviderUrl(config.baseUrl,'/v1','/videos'),method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${config.apiKey}`},body}
  }
  parseGenerateResponse(result: any): VideoGenResponse {
    if (typeof result.id === 'string' && result.id) return {isAsync:true,taskId:result.id}
    throw new Error('No task_id: 未收到视频任务 ID，提交结果待确认，请检查上游任务记录')
  }
  buildPollRequest(config: AIConfig, taskId: string): ProviderRequest {
    return {url:joinProviderUrl(config.baseUrl,'/v1',`/videos/${encodeURIComponent(taskId)}`),method:'GET',headers:{Authorization:`Bearer ${config.apiKey}`},body:undefined}
  }
  parsePollResponse(result: any): VideoPollResponse {
    const status=String(result?.status || '').toLowerCase()
    if (status === 'completed') return {status:'completed'}
    if (status === 'failed' || status === 'cancelled') return {status:'failed',error:result?.error?.message || result?.error || `任务${status}`}
    return {status:'processing'}
  }
  extractVideoUrl(): string | null { return null }
}
