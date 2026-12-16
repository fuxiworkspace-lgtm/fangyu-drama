import { isOpenAiFitUrl } from './openai-fit-images.js'

/** 已知适配器不能悄悄缩短时长；第三方网关能力以其实际配置为准。 */
export function validateVideoDuration(provider: string, baseUrl: string, value?: number | null) {
  if (value == null) return
  const duration = Number(value)
  if (!Number.isInteger(duration) || duration < 2 || duration > 30) throw new Error('视频时长必须是 2 至 30 秒的整数')
  if ((provider === 'volcengine' || (provider === 'minimax' && !isOpenAiFitUrl(baseUrl))) && (duration < 4 || duration > 15)) throw new Error('当前视频服务支持 4 至 15 秒，请调整分镜时长或切换模型')
}
