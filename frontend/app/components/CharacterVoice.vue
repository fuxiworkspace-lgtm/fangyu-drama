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
    <button type="button" class="btn btn-sm" @click="toggleApi">{{ showApi ? '收起素材库音色' : '从素材库选择音色' }}</button>
    <div v-if="showApi" class="voice-api">
      <label>搜索音色<input v-model="voiceSearch" class="input" placeholder="搜索名称、语言或用途" /></label>
      <label>素材库音色<select v-model="libraryVoice" class="input" @change="selectLibraryVoice"><option value="">请选择音色</option><option v-for="v in filteredVoices" :key="v.id" :value="String(v.id)">{{ v.name }} · {{ v.provider === 'minimax' ? 'MiniMax' : '豆包' }}</option></select></label>
      <label v-if="matchingServices.length > 1">语音服务<select v-model="selectedService" class="input"><option v-for="service in matchingServices" :key="service.id" :value="String(service.id)">{{ service.name }}</option></select></label>
      <p v-if="libraryVoice && !matchingServices.length" class="voice-hint">未找到该音色对应的语音服务，请先到 <NuxtLink to="/settings">设置 → AI 服务</NuxtLink> 添加并启用语音 API。</p>
      <p v-else-if="libraryVoice" class="voice-hint">使用设置中配置的 {{ matchingServices.find(s => String(s.id) === selectedService)?.name }}。</p>
      <label>试听文本<textarea v-model="sampleText" class="input" maxlength="80" rows="2" /></label>
      <p class="voice-hint">生成会调用语音服务并可能计费。生成后保存为角色参考音频。</p>
      <button type="button" class="btn btn-sm" :disabled="busy || !selectedService || !voiceId.trim() || !sampleText.trim()" @click="synthesize">{{ busy ? '生成中…' : '生成并绑定音色' }}</button>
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
import { assetLibraryAPI, characterAPI, type CharacterVoice } from '~/composables/useApi'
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
const voiceLibrary = ref<any[]>([])
const voiceServices = ref<any[]>([])
const voiceSearch = ref('')
const selectedService = ref('')
const libraryVoice = ref<number | string>('')
const filteredVoices = computed(() => voiceLibrary.value.filter(v => `${v.name} ${v.voice_id} ${v.language || ''} ${(v.categories || []).join(' ')}`.toLowerCase().includes(voiceSearch.value.trim().toLowerCase())))
const matchingServices = computed(() => voiceServices.value.filter(s => s.provider === provider.value))
async function toggleApi() { showApi.value = !showApi.value; if (showApi.value) { try { [voiceLibrary.value, voiceServices.value] = await Promise.all([assetLibraryAPI.voices(), assetLibraryAPI.voiceServices()]); if (libraryVoice.value) selectLibraryVoice() } catch (e) { toastError(e) } } }
function selectLibraryVoice() { const voice = voiceLibrary.value.find(v => String(v.id) === String(libraryVoice.value)); if (!voice) { selectedService.value = ''; voiceId.value = ''; return }; provider.value = voice.provider; voiceId.value = voice.voice_id; speechModel.value = voice.model; selectedService.value = String(matchingServices.value[0]?.id || '') }
const provider = ref('minimax')
const voiceId = ref('')
const speechModel = ref('speech-2.6-hd')
const sampleText = ref('你好，很高兴认识你。今天我们一起开始新的故事吧。')
async function synthesize() {
  if (busy.value) return
  const id = props.character.id
  busyIds.value = [...busyIds.value, id]
  try {
    const resp = await fetch(`/api/v1/characters/${id}/voice/synthesize`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: provider.value, config_id: Number(selectedService.value), voice_id: voiceId.value, model: speechModel.value, text: sampleText.value }) })
    const result = await resp.json()
    if (!resp.ok || result.code >= 400) throw new Error(result.message || '音色生成失败')
    emit('updated', id, result.data)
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
