import { toast } from 'vue-sonner'
import { api } from './useApi'
import { mapError, toastError } from './useToast'
import { i18n } from './i18n'

export function useAgent() {
  const running = ref(false)
  const runningType = ref<string | null>(null)

  async function run(type: string, msg: string, dramaId: number, episodeId: number, onDone?: (data?: any) => void | Promise<void>, model?: string, configId?: number, preview = false, resumeDraftId?: number, maxDuration?: number) {
    if (running.value) { toast.warning(i18n.global.t('composables.agent.busy')); return }
    running.value = true
    runningType.value = type
    try {
      const data = await api.post<any>(`/agent/${type}/chat`, {
        message: msg,
        drama_id: dramaId,
        episode_id: episodeId,
        model: model || undefined,
        config_id: configId || undefined,
        preview,
        resume_draft_id: resumeDraftId || undefined,
        max_duration: maxDuration || undefined,
      })
      await onDone?.(data)
      toast.success(preview ? '草稿已生成，请预览后选择是否采用' : i18n.global.t('composables.agent.done'))
    } catch (err: any) {
      if (type === 'storyboard_breaker' && /已停止分镜生成/.test(err?.message || '')) {
        toast.info('已停止生成，已写入的分镜草稿已保留。')
      } else if (type === 'storyboard_breaker' && /已保留 \d+ 个未完成分镜/.test(err?.message || '')) {
        const count = err.message.match(/已保留 (\d+) 个未完成分镜/)?.[1]
        toast.error(`${mapError(err)} 已保留 ${count} 个未完成分镜，请到「草稿与历史」查看，正式内容未改变。`, { duration: 12000 })
      } else toastError(err)
    } finally {
      running.value = false
      runningType.value = null
    }
  }

  return { running, runningType, run }
}
