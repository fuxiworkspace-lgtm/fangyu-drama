<template>
  <div class="profiles-layout">
    <aside class="profiles-list">
      <div class="profiles-heading"><strong>创作角色</strong><button class="btn btn-sm" @click="createProfile">＋ 新建</button></div>
      <button :class="['profile-item', { active: !selectedId }]" @click="selectProfile(null)">默认角色</button>
      <button v-for="profile in profiles" :key="profile.id" :class="['profile-item', { active: selectedId === profile.id }]" @click="selectProfile(profile.id)">{{ profile.name }}</button>
      <p class="hint">每个角色包含一套独立的编剧、资产提取、分镜和提示词配置。</p>
    </aside>
    <div v-if="!selectedId" class="profiles-editor"><slot /></div>
    <div v-else-if="profile" class="profiles-editor custom-editor">
      <div class="profile-header"><h2>{{ profile.name }}</h2><button class="btn btn-sm" @click="renameProfile">重命名</button><button class="btn btn-sm" @click="duplicateProfile">复制角色</button></div>
      <p class="hint">修改后点击保存。在项目中选择此角色，后续生成会使用它的配置。</p>
      <nav class="module-tabs"><button v-for="m in modules" :key="m.id" :class="['btn', { active: moduleId === m.id }]" @click="moduleId = m.id">{{ m.label }}</button></nav>
      <div class="editor-card">
        <label class="editor-label">System Prompt</label>
        <textarea v-model="module.prompt" class="textarea editor-text" rows="16" />
        <div class="skills-title">Skills（{{ module.skills.length }}） <button class="btn btn-sm" @click="addSkill">＋ 新增技能</button></div>
        <details v-for="skill in module.skills" :key="skill.id" class="skill-detail">
          <summary>{{ skill.name || skill.id }}</summary>
          <textarea v-model="skill.content" class="textarea editor-text" rows="14" />
          <button class="btn btn-sm" @click="removeSkill(skill.id)">删除技能</button>
        </details>
        <button class="btn btn-primary save-button" :disabled="saving" @click="saveProfile">{{ saving ? '保存中…' : '保存角色配置' }}</button>
      </div>
    </div>
  </div>
  <Teleport to="body">
    <div v-if="nameDialog" class="overlay" @click.self="closeNameDialog">
      <form class="dialog name-dialog" role="dialog" aria-modal="true" aria-labelledby="creative-name-title" @submit.prevent="submitName" @keydown.esc.stop="closeNameDialog">
        <h2 id="creative-name-title">{{ nameDialogTitle }}</h2>
        <label for="creative-name-input">名称</label>
        <input id="creative-name-input" ref="nameInput" v-model="nameDraft" class="input" maxlength="80" placeholder="请输入名称" />
        <div class="name-dialog-actions"><button type="button" class="btn" :disabled="nameBusy" @click="closeNameDialog">取消</button><button type="submit" class="btn btn-primary" :disabled="nameBusy || !nameDraft.trim()">{{ nameBusy ? '处理中…' : '确定' }}</button></div>
      </form>
    </div>
  </Teleport>
  <ConfirmDialog :open="switchConfirmOpen" title="切换创作角色" message="当前角色有未保存的修改，切换会丢失这些修改。确定继续吗？" confirm-text="继续切换" @cancel="switchConfirmOpen = false" @confirm="confirmSwitch" />
  <ConfirmDialog :open="skillToRemove !== null" title="删除技能" message="确定从当前角色的此模块中删除这个技能？保存后生效。" confirm-text="删除" @cancel="skillToRemove = null" @confirm="confirmRemoveSkill" />
</template>
<script setup>
import { toast } from 'vue-sonner'
import { useI18n } from 'vue-i18n'
import { api } from '~/composables/useApi'
const { t } = useI18n()
const profiles = ref([])
const selectedId = ref(null)
const profile = ref(null)
const moduleId = ref('script_rewriter')
const saving = ref(false)
const savedModules = ref('')
const nameDialog = ref('')
const nameDraft = ref('')
const nameInput = ref(null)
const nameBusy = ref(false)
const switchConfirmOpen = ref(false)
const pendingProfileId = ref(null)
const skillToRemove = ref(null)
const nameDialogTitle = computed(() => ({ create: '新建创作角色', duplicate: '复制创作角色', rename: '重命名角色', skill: '新增技能' })[nameDialog.value] || '')
const modules = computed(() => [{ id: 'script_rewriter', label: t('settings.agents.scriptRewriter') }, { id: 'extractor', label: t('settings.agents.extractor') }, { id: 'storyboard_breaker', label: t('settings.agents.storyboardBreaker') }, { id: 'prompt_generator', label: t('settings.agents.promptGenerator') }])
const module = computed(() => profile.value.modules[moduleId.value])
async function reload() { profiles.value = await api.get('/creative-profiles') }
async function selectProfile(id) {
  if (id === selectedId.value) return
  if (profile.value && JSON.stringify(profile.value.modules) !== savedModules.value) { pendingProfileId.value = id; switchConfirmOpen.value = true; return }
  await loadProfile(id)
}
async function loadProfile(id) {
  try { profile.value = id ? await api.get(`/creative-profiles/${id}`) : null; selectedId.value = id; savedModules.value = profile.value ? JSON.stringify(profile.value.modules) : ''; moduleId.value = 'script_rewriter' } catch (e) { toast.error(e.message) }
}
async function confirmSwitch() { switchConfirmOpen.value = false; await loadProfile(pendingProfileId.value) }
function openNameDialog(kind, value = '') { nameDraft.value = value; nameDialog.value = kind; nextTick(() => nameInput.value?.focus()) }
function closeNameDialog() { if (!nameBusy.value) nameDialog.value = '' }
function createProfile() {
  if (profile.value && JSON.stringify(profile.value.modules) !== savedModules.value) { toast.error('请先保存当前角色，再新建'); return }
  openNameDialog('create')
}
function duplicateProfile() {
  if (JSON.stringify(profile.value.modules) !== savedModules.value) { toast.error('请先保存当前角色，再复制'); return }
  openNameDialog('duplicate', `${profile.value.name} 副本`)
}
function renameProfile() { openNameDialog('rename', profile.value.name) }
function addSkill() { openNameDialog('skill') }
async function submitName() {
  const name = nameDraft.value.trim()
  if (!name || nameBusy.value) return
  nameBusy.value = true
  try {
    if (nameDialog.value === 'skill') module.value.skills.push({ id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, content: '' })
    else if (nameDialog.value === 'rename') { const saved = await api.put(`/creative-profiles/${selectedId.value}`, { name }); profile.value.name = saved.name; await reload(); toast.success('名称已保存') }
    else { const duplicate = nameDialog.value === 'duplicate'; const created = await api.post('/creative-profiles', { name, ...(duplicate ? { source_id: selectedId.value } : {}) }); await reload(); await loadProfile(created.id); toast.success(duplicate ? '角色已复制' : '角色已创建，可调整四个模块') }
    nameDialog.value = ''
  } catch (e) { toast.error(e.message) } finally { nameBusy.value = false }
}
function removeSkill(id) { skillToRemove.value = id }
function confirmRemoveSkill() { module.value.skills = module.value.skills.filter(s => s.id !== skillToRemove.value); skillToRemove.value = null }
async function saveProfile() {
  saving.value = true
  try { profile.value = await api.put(`/creative-profiles/${selectedId.value}`, { modules: profile.value.modules }); savedModules.value = JSON.stringify(profile.value.modules); toast.success('角色配置已保存') } catch (e) { toast.error(e.message) } finally { saving.value = false }
}
onMounted(() => reload().catch(e => toast.error(e.message)))
</script>
<style scoped>
.profiles-layout{display:flex;height:100%;min-height:0;overflow:hidden}.profiles-list{width:190px;flex-shrink:0;border-right:1px solid var(--border);padding:20px 12px;overflow:auto}.profiles-heading{display:flex;align-items:center;justify-content:space-between;margin:0 0 14px}.profile-item{display:block;width:100%;border:0;background:transparent;text-align:left;padding:12px;border-radius:10px;cursor:pointer;color:inherit}.profile-item.active{background:var(--accent-soft,#fff0e8);color:var(--accent,#f60);font-weight:700}.profiles-editor{flex:1;min-width:0;min-height:0}.custom-editor{overflow:auto;padding:24px}.profile-header{display:flex;align-items:center;gap:10px}.profile-header h2{margin:0;margin-right:auto}.hint{font-size:12px;color:#8992a2;line-height:1.6}.module-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:20px 0}.module-tabs .active{color:var(--accent,#f60);background:var(--accent-soft,#fff0e8)}.editor-card{background:var(--bg-card,var(--surface,white));border:1px solid var(--border);border-radius:14px;padding:20px}.editor-label,.skills-title{display:block;font-weight:600;margin-bottom:10px}.editor-text{width:100%;box-sizing:border-box;resize:vertical}.skills-title{margin-top:22px}.skill-detail{border-top:1px solid var(--border);padding:12px 0}.skill-detail summary{cursor:pointer;margin-bottom:10px}.save-button{display:block;margin:16px 0 0 auto}.name-dialog{width:420px;max-width:calc(100vw - 32px);padding:24px;display:flex;flex-direction:column;gap:14px}.name-dialog h2{font-size:18px;margin:0}.name-dialog label{font-size:13px;color:var(--text-1)}.name-dialog-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:8px}
</style>
