<template>
  <section class="character-voice" :aria-label="t('characterVoice.forCharacter', { name: character.name })" @click.stop @keydown.stop>
    <div class="voice-heading">
      <div class="voice-label"><AudioLines :size="14" /><span>{{ t('characterVoice.title') }}</span></div>
      <button type="button" class="btn btn-sm" :disabled="busy" @click="fileInput?.click()">
        <Loader2 v-if="busy" :size="12" class="animate-spin" />
        <Upload v-else :size="12" />
        {{ busy ? t('characterVoice.saving') : voiceUrl ? t('characterVoice.replace') : t('characterVoice.upload') }}
      </button>
      <input ref="fileInput" class="voice-file-input" type="file" accept=".mp3,.wav,.m4a,.aac,audio/mpeg,audio/wav,audio/mp4,audio/aac" :disabled="busy" :aria-label="t('characterVoice.upload')" @change="upload" />
    </div>
    <button type="button" class="btn btn-sm" @click="showApi = !showApi">{{ showApi ? '收起音色 API' : '选择 API 音色' }}</button>
    <div v-if="showApi" class="voice-api">
      <label>服务商<select v-model="provider" class="input" @change="selectVoiceProvider"><option value="minimax">MiniMax</option><option value="volcengine">火山引擎</option></select></label>
      <label>Base URL<input :value="voiceBaseUrl" class="input" readonly /></label>
      <label>API Key<input v-model="apiKey" class="input" type="password" autocomplete="off" placeholder="输入语音服务 API Key" /></label>
      <label v-if="provider === 'minimax'">选择音色<select v-model="voiceId" class="input"><option value="">自定义音色 ID</option><option value="female-shaonv">少女</option><option value="female-yujie">御姐</option><option value="male-qn-qingse">青涩青年</option><option value="male-qn-jingying">精英青年</option></select></label>
      <label>音色 ID<input v-model="voiceId" class="input" placeholder="输入服务商音色 ID" /></label>
      <label>语音模型<input v-model="speechModel" class="input" placeholder="例如 speech-2.6-hd" /></label>
      <label>试听文本<textarea v-model="sampleText" class="input" maxlength="80" rows="2" /></label>
      <p class="voice-hint">生成会调用语音服务并可能计费。生成后保存为角色参考音频，密钥不会保存。</p>
      <button type="button" class="btn btn-sm" :disabled="busy || !apiKey.trim() || !voiceId.trim() || !sampleText.trim()" @click="synthesize">{{ busy ? '生成中…' : '生成并绑定音色' }}</button>
    </div>
    <template v-if="voiceUrl">
      <div class="voice-file-row">
        <span class="voice-filename" :title="voiceName">{{ voiceName }}</span>
        <button type="button" class="voice-remove" :disabled="busy" @click="remove">{{ t('characterVoice.remove') }}</button>
      </div>
      <audio :key="voiceUrl" :src="voiceUrl" controls preload="none" data-character-voice :aria-label="t('characterVoice.preview', { name: character.name })" @play="onPlay" @error="playbackError = true" />
      <p v-if="playbackError" class="voice-error" role="alert">{{ t('characterVoice.playbackError') }}</p>
    </template>
    <p v-else class="voice-hint">{{ t('characterVoice.empty') }}</p>
    <p class="voice-formats">{{ t('characterVoice.formats') }}</p>
  </section>
</template>

<script setup lang="ts">
import { AudioLines, Loader2, Upload } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { characterAPI, type CharacterVoice } from '~/composables/useApi'
import { toastError } from '~/composables/useToast'

const props = defineProps<{
  character: {
    id: number
    name?: string
    voice_audio_url?: string | null
    voice_audio_name?: string | null
    voiceAudioUrl?: string | null
    voiceAudioName?: string | null
  }
}>()
const emit = defineEmits<{ updated: [id: number, voice: CharacterVoice] }>()
const { t } = useI18n()
const fileInput = ref<HTMLInputElement | null>(null)
const showApi = ref(false)
const provider = ref('minimax')
const apiKey = ref('')
const voiceId = ref('')
const speechModel = ref('speech-2.6-hd')
const voiceBaseUrl = computed(() => provider.value === 'minimax' ? 'https://api.minimaxi.com' : 'https://voice.cn-beijing.volces.com')
function selectVoiceProvider() {
  voiceId.value = ''
  speechModel.value = provider.value === 'minimax' ? 'speech-2.6-hd' : 'doubao-seed-tts-3.0'
}
const sampleText = ref('你好，很高兴认识你。今天我们一起开始新的故事吧。')
async function synthesize() {
  if (busy.value) return
  const id = props.character.id
  busyIds.value = [...busyIds.value, id]
  try {
    const resp = await fetch(`/api/v1/characters/${id}/voice/synthesize`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: provider.value, api_key: apiKey.value, voice_id: voiceId.value, model: speechModel.value, text: sampleText.value }) })
    const result = await resp.json()
    if (!resp.ok || result.code >= 400) throw new Error(result.message || '音色生成失败')
    emit('updated', id, result.data)
    apiKey.value = ''
    toast.success('音色已生成并绑定，可点击播放试听')
  } catch (error) { toastError(error) }
  finally { busyIds.value = busyIds.value.filter(value => value !== id) }
}
// 卡片与详情弹窗共用同一个角色的上传锁。
const busyIds = useState<number[]>('character-voice-busy', () => [])
const busy = computed(() => busyIds.value.includes(props.character.id))
const playbackError = ref(false)
const voiceUrl = computed(() => {
  const value = props.character.voice_audio_url ?? props.character.voiceAudioUrl ?? ''
  return value && !value.startsWith('/') && !/^https?:\/\//i.test(value) ? `/${value}` : value
})
const voiceName = computed(() => props.character.voice_audio_name || props.character.voiceAudioName || t('characterVoice.sample'))
watch(voiceUrl, () => { playbackError.value = false })

async function upload(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || busy.value) return
  if (!/\.(mp3|wav|m4a|aac)$/i.test(file.name)) { toast.error(t('characterVoice.invalidFormat')); return }
  if (!file.size) { toast.error(t('characterVoice.emptyFile')); return }
  if (file.size > 20 * 1024 * 1024) { toast.error(t('characterVoice.tooLarge')); return }
  const id = props.character.id
  busyIds.value = [...busyIds.value, id]
  try {
    const voice = await characterAPI.uploadVoice(id, file)
    emit('updated', id, voice)
    toast.success(t('characterVoice.saved'))
  } catch (error) {
    toastError(error)
  } finally {
    busyIds.value = busyIds.value.filter(value => value !== id)
  }
}

async function remove() {
  if (busy.value) return
  const id = props.character.id
  busyIds.value = [...busyIds.value, id]
  try {
    const voice = await characterAPI.removeVoice(id)
    emit('updated', id, voice)
    toast.success(t('characterVoice.removed'))
  } catch (error) {
    toastError(error)
  } finally {
    busyIds.value = busyIds.value.filter(value => value !== id)
  }
}

function onPlay(event: Event) {
  playbackError.value = false
  document.querySelectorAll<HTMLAudioElement>('audio[data-character-voice]').forEach(audio => {
    if (audio !== event.target) audio.pause()
  })
}
</script>

<style scoped>
.voice-api { display: flex; flex-direction: column; gap: 8px; }
.voice-api label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.voice-api .input { width: 100%; }
.character-voice { min-width: 0; display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--border); padding-top: 12px; margin-top: 4px; cursor: default; }
.voice-heading, .voice-label, .voice-file-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.voice-heading, .voice-file-row { justify-content: space-between; }
.voice-label { color: var(--text-1); font-size: 12px; font-weight: 600; }
.voice-label svg { color: var(--text-3); flex-shrink: 0; }
.voice-heading .btn { flex-shrink: 0; }
.voice-file-input { display: none; }
.voice-filename { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--text-2); }
.voice-remove { flex-shrink: 0; background: none; border: none; padding: 4px; color: var(--text-3); font: inherit; font-size: 12px; cursor: pointer; transition: color 0.15s; }
.voice-remove:hover { color: var(--action-danger); }
.voice-remove:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
.voice-remove:disabled { opacity: 0.5; cursor: default; }
.character-voice audio { display: block; width: 100%; min-width: 0; height: 36px; }
.voice-hint, .voice-formats, .voice-error { margin: 0; font-size: 11px; line-height: 1.6; }
.voice-hint { color: var(--text-2); }
.voice-formats { color: var(--text-3); }
.voice-error { color: var(--action-danger); }
</style>
