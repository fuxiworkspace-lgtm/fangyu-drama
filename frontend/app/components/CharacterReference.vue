<template>
  <section class="character-reference" @click.stop @keydown.stop>
    <div class="reference-heading"><strong>人物参考图</strong><button type="button" class="btn btn-sm" :disabled="busy" @click="fileInput?.click()">{{ busy ? '保存中…' : reference ? '更换人物卡' : '上传人物卡' }}</button></div>
    <input ref="fileInput" type="file" class="reference-input" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" @change="upload" />
    <div v-if="reference" class="reference-current"><img :src="imageSrc" alt="人物参考图" /><span>生成角色形象时将参考此图</span><button type="button" class="btn btn-sm" :disabled="busy" @click="remove">解除参考</button></div>
    <p v-else class="reference-hint">上传人物卡后，生成形象时将参考人物外观。</p>
  </section>
</template>
<script setup>
import { toast } from 'vue-sonner'
import { characterAPI, uploadAPI } from '~/composables/useApi'
const props = defineProps({ character: { type: Object, required: true } })
const emit = defineEmits(['updated'])
const fileInput = ref(null), busy = ref(false)
const reference = computed(() => {
  const value = props.character.reference_images ?? props.character.referenceImages
  if (value != null && value !== '') { try { const list = Array.isArray(value) ? value : JSON.parse(value); return Array.isArray(list) ? list[0] || '' : '' } catch { return '' } }
  return [props.character.local_path, props.character.localPath, props.character.image_url, props.character.imageUrl].find(v => /^\/?static\/uploads\//.test(v || '')) || ''
})
const imageSrc = computed(() => reference.value && !reference.value.startsWith('/') ? `/${reference.value}` : reference.value)
async function upload(event) {
  const input = event.target, file = input.files?.[0]; input.value = ''
  if (!file || busy.value) return
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024) { toast.error('请选择不超过 20MB 的 JPG、PNG 或 WebP 图片'); return }
  busy.value = true
  try { const uploaded = await uploadAPI.image(file); await characterAPI.update(props.character.id, { reference_images: [uploaded.path] }); toast.success('人物卡已绑定'); emit('updated') } catch (e) { toast.error(e.message || '人物卡上传失败') } finally { busy.value = false }
}
async function remove() { if (busy.value) return; busy.value = true; try { await characterAPI.update(props.character.id, { reference_images: [] }); toast.success('已解除人物卡参考'); emit('updated') } catch (e) { toast.error(e.message || '解除失败') } finally { busy.value = false } }
</script>
<style scoped>
.character-reference{border-top:1px solid var(--border);padding-top:12px;margin-top:12px}.reference-heading,.reference-current{display:flex;align-items:center;gap:8px}.reference-heading strong{font-size:13px;margin-right:auto}.reference-input{display:none}.reference-current{margin-top:8px;font-size:12px;color:var(--text-2)}.reference-current img{width:42px;height:42px;object-fit:cover;border-radius:7px}.reference-current span{flex:1}.reference-hint{font-size:12px;color:var(--text-2);margin:8px 0 0}
</style>
