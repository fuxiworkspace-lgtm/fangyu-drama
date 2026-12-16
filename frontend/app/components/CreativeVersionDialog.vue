<template>
  <Teleport to="body"><div v-if="open" class="overlay" @click.self="$emit('close')">
    <div class="dialog version-dialog" role="dialog" aria-modal="true" aria-label="创作版本">
      <header class="dialog-head"><h2 class="dialog-title">{{ kind === 'script' ? '剧本' : '分镜' }}草稿与历史版本</h2><button class="btn btn-sm ml-auto" @click="$emit('close')">关闭</button></header>
      <div class="version-body">
        <aside class="version-list"><p class="dim">选择版本查看内容</p><button v-for="v in versions" :key="v.id" class="version-option" :class="{active: chosen?.id === v.id}" @click="chosen = v"><strong>{{ v.state === 'draft' ? '待采用草稿' : v.state === 'history' ? '历史版本' : v.state === 'applied' ? '已采用草稿' : v.state === 'failed' ? '生成失败' : '生成中' }}</strong><small>{{ formatDate(v.created_at) }}</small></button><p v-if="!versions.length" class="dim">暂无版本</p></aside>
        <section class="version-content" v-if="chosen"><p class="dim">{{ incomplete ? '此草稿生成未完成，内容可能不完整，请先检查。' : chosen.state === 'history' ? '恢复此版本前会保留当前内容。' : '使用前请检查内容；当前版本会保留在历史中。' }}</p>
          <pre v-if="kind === 'script'" class="version-text">{{ chosen.payload.script_content || '（无内容）' }}</pre>
          <div v-else class="version-shots"><article v-for="(shot, index) in shotRows" :key="index"><strong>分镜 {{ shot.shot_number || shot.storyboard_number || index + 1 }} · {{ shot.duration || 0 }} 秒</strong><p>{{ shot.description || '（无画面描述）' }}</p><p v-if="shot.video_prompt" class="dim">{{ shot.video_prompt }}</p></article><p v-if="!shotRows.length">暂无分镜</p></div>
        </section>
      </div>
      <footer class="dialog-foot"><span class="dim">{{ activeStoryboard && kind === 'storyboard' ? '分镜正在生成，完成后可切换版本。' : '使用前会保留当前版本。' }}</span><button v-if="canApply" class="btn btn-primary ml-auto" :disabled="busy || (activeStoryboard && kind === 'storyboard')" @click="confirmOpen = true">{{ chosen.state === 'history' ? '恢复此版本' : '使用此草稿' }}</button></footer>
    </div>
  </div></Teleport>
  <ConfirmDialog :open="confirmOpen" title="确认使用此版本" :message="incomplete ? '这份草稿生成未完成，内容可能不完整。使用后将替换当前内容，替换前会保留历史版本。确定继续吗？' : '此版本将替换当前内容，替换前会保留历史版本。请确认版本适用于当前剧本。确定继续吗？'" confirm-text="确定使用" :loading="busy" @cancel="confirmOpen = false" @confirm="apply" />
</template>
<script setup>
import { api } from '~/composables/useApi'
import { toast } from 'vue-sonner'
const props = defineProps({open:Boolean, episodeId:Number, kind:String, preferredId:Number, activeStoryboard:Boolean})
const emit = defineEmits(['close','applied'])
const versions=ref([]), chosen=ref(null), busy=ref(false), confirmOpen=ref(false)
const shotRows=computed(() => chosen.value?.payload?.shots || chosen.value?.payload?.rows || [])
const incomplete = computed(() => ['failed', 'generating'].includes(chosen.value?.state))
const canApply = computed(() => {
  const v = chosen.value
  if (!v) return false
  if (v.state === 'history') return true
  if (!['draft', 'applied', 'failed'].includes(v.state) && !(props.kind === 'storyboard' && v.state === 'generating')) return false
  return props.kind === 'script' ? !!v.payload?.script_content?.trim() : Array.isArray(v.payload?.shots) && v.payload.shots.length > 0
})
const formatDate = value => new Date(value).toLocaleString()
watch(() => [props.open, props.episodeId, props.kind, props.preferredId], async () => {
  if (!props.open || !props.episodeId) return
  try { versions.value = await api.get(`/creative-versions/${props.episodeId}?kind=${props.kind}`); chosen.value = versions.value.find(v => v.id === props.preferredId) || versions.value.find(v => ['draft','history'].includes(v.state)) || versions.value[0] || null } catch(e) { toast.error(e.message) }
}, {immediate:true})
async function apply() { if (!chosen.value || busy.value) return; busy.value=true; try { await api.post(`/creative-versions/${props.episodeId}/${chosen.value.id}/apply`, { allow_incomplete: incomplete.value, allow_changed_baseline: true }); confirmOpen.value=false; toast.success('版本已切换'); emit('applied'); emit('close') } catch(e) { toast.error(e.message); confirmOpen.value=false } finally { busy.value=false } }
</script>
<style scoped>
.version-dialog{width:min(1000px,calc(100vw - 40px));height:min(760px,calc(100vh - 50px))}.version-body{display:flex;flex:1;min-height:0}.version-list{width:200px;overflow:auto;padding:16px;border-right:1px solid var(--border);flex-shrink:0}.version-option{display:flex;flex-direction:column;gap:5px;width:100%;border:0;border-radius:8px;text-align:left;padding:10px;background:transparent;color:inherit;cursor:pointer}.version-option.active{background:var(--accent-bg);color:var(--accent)}.version-option small{opacity:.7}.version-content{flex:1;min-width:0;overflow:auto;padding:20px}.version-text{white-space:pre-wrap;font:inherit;line-height:1.7}.version-shots article{padding:12px 0;border-bottom:1px solid var(--border);white-space:pre-wrap}.version-shots p{margin:8px 0;line-height:1.6}
</style>
