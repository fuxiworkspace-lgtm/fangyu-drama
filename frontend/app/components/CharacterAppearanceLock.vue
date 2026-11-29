<template>
  <div class="appearance-lock" @click.stop>
    <template v-if="locked">
      <div class="lock-summary">
        <img :src="imageSrc(locked)" alt="已锁定的角色定妆图" />
        <span>已锁定定妆图<br><small>后续视频优先参考此形象；重绘不会替换它。</small></span>
      </div>
      <div class="lock-actions">
        <button v-if="current && changed" type="button" class="btn btn-sm" :disabled="busy" @click="change('lock')">用当前图和描述更新锁定</button>
        <button type="button" class="btn btn-sm" :disabled="busy" @click="change('unlock')">解除锁定</button>
      </div>
      <details v-if="savedAppearance !== null || savedStyling !== null"><summary>查看已锁定的样貌和服装</summary><small>样貌：{{ savedAppearance || '未填写' }}<br>妆造：{{ savedStyling || '未填写' }}</small></details>
      <small v-if="changed">当前图或描述与锁定版本不同；更新锁定后新分镜和视频才会使用当前版本。</small>
    </template>
    <template v-else>
      <button type="button" class="btn btn-sm" :disabled="busy || !current" @click="change('lock')">锁定当前定妆图</button>
      <small>确认图像、样貌和妆造后一起锁定，后续分镜和视频优先参考。</small>
    </template>
  </div>
</template>
<script setup>
import { toast } from 'vue-sonner'
import { characterAPI } from '~/composables/useApi'
import { toastError } from '~/composables/useToast'
const props = defineProps({ character: { type: Object, required: true } })
const emit = defineEmits(['updated'])
const busy = ref(false)
const current = computed(() => props.character.image_url || props.character.imageUrl || '')
const locked = computed(() => props.character.locked_image_url || props.character.lockedImageUrl || '')
const appearance = computed(() => props.character.appearance || '')
const styling = computed(() => props.character.styling || '')
const savedAppearance = computed(() => props.character.locked_appearance ?? props.character.lockedAppearance ?? null)
const savedStyling = computed(() => props.character.locked_styling ?? props.character.lockedStyling ?? null)
const changed = computed(() => current.value !== locked.value || savedAppearance.value !== appearance.value || savedStyling.value !== styling.value)
function imageSrc(path) { return /^(https?:|data:|\/)/.test(path) ? path : `/${path}` }
async function change(action) {
  busy.value = true
  try {
    await characterAPI.setAppearanceLock(props.character.id, action, current.value, appearance.value, styling.value)
    toast.success(action === 'lock' ? '定妆图已锁定' : '已解除定妆锁定')
    emit('updated')
  } catch (error) { toastError(error) }
  finally { busy.value = false }
}
</script>
<style scoped>
.appearance-lock{margin-top:8px;padding:8px;border:1px solid var(--border);border-radius:8px;display:flex;flex-direction:column;align-items:flex-start;gap:6px;font-size:12px}.appearance-lock small{color:var(--text-3);line-height:1.45}.lock-summary{display:flex;gap:8px;align-items:center}.lock-summary img{width:52px;height:52px;object-fit:cover;border-radius:6px}.lock-actions{display:flex;gap:6px;flex-wrap:wrap}
</style>
