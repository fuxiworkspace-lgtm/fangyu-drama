<template>
  <div class="profiles-layout">
    <aside class="profiles-list">
      <div class="profiles-heading"><strong>创作角色</strong><button class="btn btn-sm" @click="createProfile">＋ 新建</button></div>
      <button class="btn btn-sm" @click="createProfile('heritage')">用非遗漫剧导演模板新建</button>
      <button :class="['profile-item', { active: !selectedId }]" @click="selectProfile(null)">默认角色</button>
      <button v-for="profile in profiles" :key="profile.id" :class="['profile-item', { active: selectedId === profile.id }]" @click="selectProfile(profile.id)">{{ profile.name }}</button>
      <p class="hint">这里用于编辑角色，点击角色不会启用。请在项目页面顶部的「创作角色」中选择，选择后对该项目的后续生成生效。</p>
    </aside>
    <div v-if="!selectedId" class="profiles-editor default-editor">
      <details class="editor-card default-guide"><summary><strong>默认角色说明书</strong><span class="hint"> · 四个模块共用的创作方向</span></summary><div class="guide-grid"><label v-for="field in guideFields" :key="field.key" class="field"><span class="field-label">{{ field.label }}</span><textarea v-model="defaultGuide[field.key]" class="textarea" rows="2" :placeholder="field.placeholder" maxlength="4000" /></label></div><button class="btn btn-primary save-button" :disabled="saving" @click="saveDefaultGuide">保存说明书</button></details>
      <div class="default-modules"><slot /></div>
    </div>
    <div v-else-if="profile" class="profiles-editor custom-editor">
      <div class="profile-header"><h2>{{ profile.name }}</h2><button class="btn btn-sm" @click="renameProfile">重命名</button><button class="btn btn-sm" @click="duplicateProfile">复制角色</button></div>
      <p class="hint">修改后点击保存。在项目中选择此角色，后续生成会使用它的配置。</p>
      <details class="editor-card guide-card">
        <summary><strong>创作角色说明书</strong><span class="hint"> · 四个模块共用的创作方向</span></summary>
        <p class="hint">填写后保存。具体模块的工具与格式要求仍会生效。</p>
        <div class="guide-grid"><label v-for="field in guideFields" :key="field.key" class="field"><span class="field-label">{{ field.label }}</span><textarea v-model="profile.guide[field.key]" class="textarea" rows="2" :placeholder="field.placeholder" maxlength="4000" /></label></div>
        <button class="btn btn-primary save-button" :disabled="saving" @click="saveProfile">{{ saving ? '保存中…' : '保存角色配置' }}</button>
      </details>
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
const defaultGuide = ref({})
const savedDefaultGuide = ref('{}')
const nameDialog = ref('')
const nameDraft = ref('')
const nameInput = ref(null)
const nameBusy = ref(false)
const switchConfirmOpen = ref(false)
const pendingProfileId = ref(null)
const skillToRemove = ref(null)
const nameDialogTitle = computed(() => ({ heritage: '从非遗模板新建角色', create: '新建创作角色', duplicate: '复制创作角色', rename: '重命名角色', skill: '新增技能' })[nameDialog.value] || '')
const modules = computed(() => [{ id: 'script_rewriter', label: t('settings.agents.scriptRewriter') }, { id: 'extractor', label: t('settings.agents.extractor') }, { id: 'storyboard_breaker', label: t('settings.agents.storyboardBreaker') }, { id: 'prompt_generator', label: t('settings.agents.promptGenerator') }])
const guideFields = [{key:'genre',label:'擅长题材',placeholder:'例如：都市情感、家庭故事'}, {key:'audience',label:'目标观众',placeholder:'例如：喜欢人物关系和反转的观众'}, {key:'emotion',label:'情绪基调',placeholder:'例如：克制、温暖、细腻'}, {key:'narrative',label:'叙事方式',placeholder:'例如：对白自然，冲突逐步递进'}, {key:'visual',label:'视觉方向',placeholder:'例如：自然光、生活化场景'}, {key:'camera',label:'镜头风格',placeholder:'例如：中近景为主，运镜平稳'}, {key:'requirements',label:'固定要求',placeholder:'例如：保留人物关系和时代背景'}, {key:'avoid',label:'避免事项',placeholder:'例如：不要无故改变结局'}]
const module = computed(() => profile.value.modules[moduleId.value])
const currentConfig = () => JSON.stringify({modules: profile.value.modules, guide: profile.value.guide})
async function reload() { profiles.value = await api.get('/creative-profiles') }
async function selectProfile(id) {
  if (id === selectedId.value) return
  if (!selectedId.value && JSON.stringify(defaultGuide.value) !== savedDefaultGuide.value) { toast.warning('请先保存默认角色说明书'); return }
  if (profile.value && currentConfig() !== savedModules.value) { pendingProfileId.value = id; switchConfirmOpen.value = true; return }
  await loadProfile(id)
}
async function loadProfile(id) {
  try { profile.value = id ? await api.get(`/creative-profiles/${id}`) : null; selectedId.value = id; if (profile.value) profile.value.guide ||= {}; savedModules.value = profile.value ? currentConfig() : ''; moduleId.value = 'script_rewriter' } catch (e) { toast.error(e.message) }
}
async function confirmSwitch() { switchConfirmOpen.value = false; await loadProfile(pendingProfileId.value) }
function openNameDialog(kind, value = '') { nameDraft.value = value; nameDialog.value = kind; nextTick(() => nameInput.value?.focus()) }
function closeNameDialog() { if (!nameBusy.value) nameDialog.value = '' }
function createProfile(kind) {
  if (!selectedId.value && JSON.stringify(defaultGuide.value) !== savedDefaultGuide.value) { toast.warning('请先保存默认角色说明书'); return }
  if (profile.value && currentConfig() !== savedModules.value) { toast.error('请先保存当前角色，再新建'); return }
  if (kind === 'heritage') openNameDialog('heritage', '非遗叙事漫剧导演')
  else openNameDialog('create')
}
function duplicateProfile() {
  if (currentConfig() !== savedModules.value) { toast.error('请先保存当前角色，再复制'); return }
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
    else { const duplicate = nameDialog.value === 'duplicate'; const created = await api.post('/creative-profiles', { name, ...(nameDialog.value === 'heritage' ? { template: 'heritage-director' } : {}), ...(duplicate ? { source_id: selectedId.value } : {}) }); await reload(); await loadProfile(created.id); toast.success(duplicate ? '角色已复制' : '角色已创建，可调整四个模块') }
    nameDialog.value = ''
  } catch (e) { toast.error(e.message) } finally { nameBusy.value = false }
}
function removeSkill(id) { skillToRemove.value = id }
function confirmRemoveSkill() { module.value.skills = module.value.skills.filter(s => s.id !== skillToRemove.value); skillToRemove.value = null }
async function saveProfile() {
  saving.value = true
  try { profile.value = await api.put(`/creative-profiles/${selectedId.value}`, { modules: profile.value.modules, guide: profile.value.guide }); savedModules.value = currentConfig(); toast.success('角色配置已保存') } catch (e) { toast.error(e.message) } finally { saving.value = false }
}
async function saveDefaultGuide() { saving.value = true; try { defaultGuide.value = await api.put('/creative-profiles/default/guide', defaultGuide.value); savedDefaultGuide.value = JSON.stringify(defaultGuide.value); toast.success('说明书已保存') } catch(e) { toast.error(e.message) } finally { saving.value = false } }
onMounted(async () => { try { await reload(); defaultGuide.value = await api.get('/creative-profiles/default/guide'); savedDefaultGuide.value = JSON.stringify(defaultGuide.value) } catch(e) { toast.error(e.message) } })
</script>
<style scoped>
.guide-card{margin-top:16px}.guide-card summary,.default-guide summary{cursor:pointer}.guide-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.guide-grid .field{margin:0}.default-editor{display:flex;flex-direction:column}.default-guide{margin:16px 16px 0;max-height:45%;overflow:auto;flex-shrink:0}.default-guide .guide-grid{margin-top:12px}.default-modules{flex:1;min-height:0}
.profiles-layout{display:flex;height:100%;min-height:0;overflow:hidden}.profiles-list{width:190px;flex-shrink:0;border-right:1px solid var(--border);padding:20px 12px;overflow:auto}.profiles-heading{display:flex;align-items:center;justify-content:space-between;margin:0 0 14px}.profile-item{display:block;width:100%;border:0;background:transparent;text-align:left;padding:12px;border-radius:10px;cursor:pointer;color:inherit}.profile-item.active{background:var(--accent-soft,#fff0e8);color:var(--accent,#f60);font-weight:700}.profiles-editor{flex:1;min-width:0;min-height:0}.custom-editor{overflow:auto;padding:24px}.profile-header{display:flex;align-items:center;gap:10px}.profile-header h2{margin:0;margin-right:auto}.hint{font-size:12px;color:#8992a2;line-height:1.6}.module-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:20px 0}.module-tabs .active{color:var(--accent,#f60);background:var(--accent-soft,#fff0e8)}.editor-card{background:var(--bg-card,var(--surface,white));border:1px solid var(--border);border-radius:14px;padding:20px}.editor-label,.skills-title{display:block;font-weight:600;margin-bottom:10px}.editor-text{width:100%;box-sizing:border-box;resize:vertical}.skills-title{margin-top:22px}.skill-detail{border-top:1px solid var(--border);padding:12px 0}.skill-detail summary{cursor:pointer;margin-bottom:10px}.save-button{display:block;margin:16px 0 0 auto}.name-dialog{width:420px;max-width:calc(100vw - 32px);padding:24px;display:flex;flex-direction:column;gap:14px}.name-dialog h2{font-size:18px;margin:0}.name-dialog label{font-size:13px;color:var(--text-1)}.name-dialog-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:8px}
</style>
