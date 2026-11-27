<template>
  <label class="creative-select" title="切换只影响后续生成，已有内容不变">
    <span>创作角色</span>
    <select :value="selected ?? ''" :disabled="saving" @change="change">
      <option value="">默认角色</option>
      <option v-for="p in profiles" :key="p.id" :value="p.id">{{ p.name }}</option>
    </select>
  </label>
</template>
<script setup>
import { toast } from 'vue-sonner'
import { api } from '~/composables/useApi'
const props = defineProps({ dramaId: { type: Number, required: true } })
const profiles = ref([])
const selected = ref(null)
const saving = ref(false)
async function load() {
  const [list, selection] = await Promise.all([api.get('/creative-profiles'), api.get(`/creative-profiles/project/${props.dramaId}/selection`)])
  profiles.value = list; selected.value = selection.profile_id
}
async function change(event) {
  const value = event.target.value ? Number(event.target.value) : null
  saving.value = true
  try { await api.put(`/creative-profiles/project/${props.dramaId}/selection`, { profile_id: value }); selected.value = value; toast.success('已切换创作角色，后续生成生效') }
  catch (e) { event.target.value = selected.value ?? ''; toast.error(e.message) }
  finally { saving.value = false }
}
onMounted(() => load().catch(e => toast.error(e.message)))
</script>
<style scoped>
.creative-select{display:inline-flex;align-items:center;gap:6px;color:#697386;font-size:13px;white-space:nowrap}.creative-select select{max-width:150px;border:1px solid #d8dde5;border-radius:18px;background:var(--surface,#fff);color:inherit;padding:7px 10px;cursor:pointer}
</style>
