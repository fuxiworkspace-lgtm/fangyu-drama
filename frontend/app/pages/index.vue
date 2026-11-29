<template>
  <div class="page">
    <!-- 紧凑头部：标题 + 统计 + 新建 一行 -->
    <div class="launcher-head">
      <div class="head-left">
        <h1 class="launcher-title">{{ t('index.hero.title') }}</h1>
        <span class="launcher-sub">{{ t('index.hero.sub') }}</span>
      </div>
      <div class="hero-stats">
        <span class="tag">{{ t('index.hero.projectCount', { n: dramas.length }) }}</span>
        <span class="tag tag-success">{{ t('index.hero.activeCount', { n: dramas.filter(d => currentStatus(d) === 'active').length }) }}</span>
        <span class="tag tag-accent">{{ t('index.hero.styleCount', { n: stylePresets.length }) }}</span>
      </div>
      <div class="head-actions">
        <button class="btn btn-icon tour-help-btn" :title="t('tour.helpTitle')" @click="startTour('index', INDEX_TOUR, t)">
          <CircleHelp :size="15" :stroke-width="1.8" />
        </button>
        <button class="btn btn-primary" @click="showCreate = true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
            <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
          </svg>
          {{ t('index.create') }}
        </button>
      </div>
    </div>

    <section class="workspace-shortcuts" aria-label="创作快捷入口">
      <button type="button" class="workspace-shortcut workspace-primary" @click="showCreate = true"><span class="shortcut-icon"><Clapperboard :size="21" /></span><span><strong>开始创作</strong><small>新建项目，开始剧本与视频制作</small></span><ArrowUpRight :size="16" class="shortcut-arrow" /></button>
      <NuxtLink to="/assets" class="workspace-shortcut"><span class="shortcut-icon"><Database :size="21" /></span><span><strong>资产管理</strong><small>人物、场景和音色统一管理</small></span><ArrowUpRight :size="16" class="shortcut-arrow" /></NuxtLink>
      <NuxtLink to="/settings" class="workspace-shortcut"><span class="shortcut-icon"><SlidersHorizontal :size="21" /></span><span><strong>创作设置</strong><small>配置 AI 服务、风格与角色</small></span><ArrowUpRight :size="16" class="shortcut-arrow" /></NuxtLink>
    </section>
    <div class="projects-heading"><h2>我的项目</h2><span>继续你的创作</span></div>
    <div class="toolbar">
      <label class="search-box">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <circle cx="11" cy="11" r="7"/><path d="m21 21-4.35-4.35"/>
        </svg>
        <input v-model.trim="searchKeyword" class="input" :placeholder="t('index.searchPlaceholder')" />
      </label>
      <div class="chip-row">
        <button
          v-for="f in filters"
          :key="f.value"
          type="button"
          class="filter-chip"
          :class="{ on: statusFilter === f.value }"
          @click="statusFilter = f.value"
        >
          {{ f.label }}
        </button>
      </div>
      <div class="sort-select-wrap">
        <BaseSelect v-model="sortMode" :options="sortOptions" :searchable="false" />
      </div>
    </div>

    <!-- 加载骨架：卡片 -->
    <div v-if="loading" class="project-grid">
      <div v-for="i in 8" :key="i" class="card skeleton-card">
        <div class="skeleton-cover"></div>
        <div class="skeleton-body">
          <div class="skeleton-line w-60"></div>
          <div class="skeleton-line w-40"></div>
        </div>
      </div>
    </div>

    <!-- 项目卡片网格 -->
    <div v-else-if="filteredDramas.length" class="project-grid">
      <article
        v-for="(d, i) in filteredDramas"
        :key="d.id"
        class="card project-card"
        :style="{ animationDelay: `${i * 0.04}s` }"
        tabindex="0"
        role="button"
        :aria-label="t('index.openProjectAria', { title: d.title })"
        @click="openDrama(d)"
        @keydown.enter.prevent="openDrama(d)"
        @keydown.space.prevent="openDrama(d)"
      >
        <div class="project-cover">
          <span class="cover-initial">{{ coverInitial(d) }}</span>
          <span v-if="d.aspect_ratio && d.aspect_ratio !== 'adaptive'" class="cover-ratio">{{ d.aspect_ratio }}</span>
          <div class="status-wrap" @click.stop>
            <AppMenu
              :open="statusMenuId === d.id"
              placement="bottom-start"
              :min-width="120"
              @update:open="(v) => { statusMenuId = v ? d.id : null }"
            >
              <template #trigger>
                <button type="button" class="cover-badge status-badge" :title="t('index.statusBadgeTitle')">
                  <span class="status-dot" :class="statusDotClass(d)"></span>
                  {{ projectStatus(d) }}
                </button>
              </template>
              <AppMenuItem
                v-for="s in statusOptions"
                :key="s.value"
                :selected="currentStatus(d) === s.value"
                @click="setDramaStatus(d, s.value)"
              >{{ s.label }}</AppMenuItem>
            </AppMenu>
          </div>
          <div class="more-wrap" @click.stop>
            <AppMenu
              :open="activeMenuId === d.id"
              placement="bottom-end"
              :min-width="140"
              @update:open="(v) => { activeMenuId = v ? d.id : null }"
            >
              <template #trigger>
                <button class="btn btn-icon btn-sm cover-more" type="button" :title="t('common.more')">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                    <circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>
                  </svg>
                </button>
              </template>
              <AppMenuItem @click="activeMenuId = null; openDrama(d)">{{ t('index.openProject') }}</AppMenuItem>
              <AppMenuItem danger @click="activeMenuId = null; dramaToDelete = d">{{ t('index.deleteProject') }}</AppMenuItem>
            </AppMenu>
          </div>
        </div>
        <div class="project-body">
          <h2 class="project-name truncate">{{ d.title }}</h2>
          <div class="project-meta">
            <span v-if="d.style" class="tag tag-accent">{{ styleLabel(d.style) }}</span>
            <span class="dim">{{ t('index.projectMeta', { chars: d.characters?.length || 0, scenes: d.scenes?.length || 0, eps: d.episodes?.length || 0 }) }}</span>
          </div>
          <div class="project-foot dim">
            <Clock :size="11" :stroke-width="1.8" />
            {{ fmtDate(d.updated_at || d.updatedAt) }}
          </div>
        </div>
      </article>
    </div>

    <div v-else class="empty-state">
      <div class="empty-icon">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
          <rect x="3" y="3" width="18" height="18" rx="3"/>
          <line x1="12" y1="8" x2="12" y2="16"/>
          <line x1="8" y1="12" x2="16" y2="12"/>
        </svg>
      </div>
      <p class="empty-title">{{ dramas.length ? t('index.emptyFilteredTitle') : t('index.emptyTitle') }}</p>
      <p class="empty-desc">{{ dramas.length ? t('index.emptyFilteredDesc') : t('index.emptyDesc') }}</p>
      <button v-if="!dramas.length" class="btn btn-primary" @click="showCreate = true">{{ t('index.create') }}</button>
    </div>

    <div v-if="showCreate" class="overlay" @click.self="showCreate = false">
      <div class="dialog create-dialog">
        <div class="dialog-head">
          <div class="modal-icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
              <rect x="3" y="3" width="18" height="18" rx="3"/>
              <line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>
            </svg>
          </div>
          <div class="dialog-head-copy">
            <h2 class="dialog-title">{{ t('index.createDialog.title') }}</h2>
            <p class="dialog-desc">{{ t('index.createDialog.desc') }}</p>
          </div>
        </div>
        <form @submit.prevent="create" class="dialog-form">
          <div class="dialog-body">
            <label class="field">
              <span class="field-label">{{ t('index.createDialog.name') }} <span class="required">*</span></span>
              <input v-model="form.title" class="input" :placeholder="t('index.createDialog.namePlaceholder')" required autofocus />
            </label>
            <div class="field"><span class="field-label">剧本来源</span>
              <div class="source-options"><button type="button" :class="{active: scriptMode === 'manual'}" @click="scriptMode = 'manual'">逐集填写<small>先创建项目，之后逐集添加剧本</small></button><button type="button" :class="{active: scriptMode === 'import'}" @click="scriptMode = 'import'">导入整部剧本<small>按集标题识别，确认后创建各集</small></button></div>
              <template v-if="scriptMode === 'import'">
                <span class="field-hint">粘贴剧本或导入 UTF-8 的 TXT / Markdown 文件。支持“第1集”“第一集”等标题；未识别到标题时保留为一集。</span>
                <input type="file" accept=".txt,.md,text/plain,text/markdown" @change="readScriptFile" />
                <textarea v-model="scriptText" class="input script-input" placeholder="粘贴整部剧本，例如：&#10;第一集 标题&#10;剧本内容……&#10;第二集 标题&#10;剧本内容……" @input="importPreview = []"></textarea>
                <button type="button" class="btn btn-sm" @click="previewImport">识别并预览分集</button>
                <div v-if="importPreview.length" class="import-preview"><strong>分集预览（{{ importPreview.length }} 集）</strong><p class="field-hint">可修改标题或内容；请核对分集边界后创建。</p><div v-for="(ep, i) in importPreview" :key="i" class="import-episode"><input v-model="ep.title" class="input" :aria-label="`第${i + 1}集标题`" /><textarea v-model="ep.content" class="input" rows="4" :aria-label="`第${i + 1}集内容`"></textarea><button v-if="importPreview.length > 1" type="button" class="btn btn-sm" @click="mergeImportEpisode(i)">{{ i ? '合并到上一集' : '合并到下一集' }}</button></div></div>
              </template>
            </div>
            <div class="field">
              <span class="field-label">{{ t('index.createDialog.style') }}</span>
              <input v-model="styleSearch" class="input" :placeholder="locale === 'zh' ? '搜索风格名称' : 'Search styles'" />
              <div class="style-grid" role="radiogroup" :aria-label="t('index.createDialog.style')">
                <button v-for="p in visibleStyles" :key="p.id" type="button" class="style-card" :class="[styleCategory(p), { selected: form.style === p.value }]" role="radio" :aria-checked="form.style === p.value" @click="form.style = p.value">
                  <span class="style-card-art" :style="stylePreview(p)" aria-hidden="true"></span><span class="style-card-name">{{ p.name }}</span>
                </button>
              </div>
              <span v-if="!visibleStyles.length" class="field-hint">{{ locale === 'zh' ? '没有找到匹配的风格' : 'No matching styles' }}</span>
              <button v-if="!styleSearch && filteredStyles.length > 14" class="style-expand" type="button" @click="stylesExpanded = !stylesExpanded">{{ stylesExpanded ? (locale === 'zh' ? '收起' : 'Show less') : (locale === 'zh' ? `展开全部 ${filteredStyles.length} 种风格` : `Show all ${filteredStyles.length} styles`) }}</button>
              <span v-if="selectedStyleDesc" class="field-hint">{{ selectedStyleDesc }}</span>
            </div>
            <label class="field">
              <span class="field-label">{{ t('index.createDialog.aspectRatio') }}</span>
              <BaseSelect v-model="form.aspect_ratio" :options="aspectRatioOptions" :placeholder="t('index.createDialog.aspectRatioPlaceholder')" />
              <span class="field-hint">{{ t('index.createDialog.aspectRatioHint') }}</span>
            </label>
          </div>
          <div class="dialog-foot">
            <button type="button" class="btn" @click="showCreate = false">{{ t('common.cancel') }}</button>
            <button type="submit" class="btn btn-primary" :disabled="creating">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
              </svg>
              {{ t('index.createDialog.submit') }}
            </button>
          </div>
        </form>
      </div>
    </div>
    <ConfirmDialog
      :open="!!dramaToDelete"
      :title="t('index.deleteDialog.title')"
      :message="t('index.deleteDialog.message', { title: dramaToDelete?.title })"
      :loading="deletingDrama"
      @confirm="confirmDelDrama"
      @cancel="dramaToDelete = null"
    />
  </div>
</template>

<script setup>
import { stylePreviewNames, stylePreview, styleCategory } from '~/utils/style-preview'
import { toast } from 'vue-sonner'
import { toastError } from '~/composables/useToast'
import { useI18n } from 'vue-i18n'
import { Clock, CircleHelp, Clapperboard, Database, SlidersHorizontal, ArrowUpRight } from 'lucide-vue-next'
import { dramaAPI, stylePresetAPI } from '~/composables/useApi'
import BaseSelect from '~/components/BaseSelect.vue'
import { splitScript } from '~/utils/split-script'
import { startTour, autoTour } from '~/composables/useTour'

const { t, locale } = useI18n()

const dramas = ref([])
const loading = ref(false)
const showCreate = ref(false)
const searchKeyword = ref('')
const statusFilter = ref('all')
const sortMode = ref('updated')
const sortOptions = computed(() => ([
  { label: t('index.sortUpdated'), value: 'updated' },
  { label: t('index.sortTitle'), value: 'title' },
]))
const activeMenuId = ref(null)
const dramaToDelete = ref(null)
const deletingDrama = ref(false)
const form = ref({ title: '', style: '', aspect_ratio: '16:9' })
const scriptMode = ref('manual')
const scriptText = ref('')
const importPreview = ref([])
const creating = ref(false)
async function readScriptFile(event) {
  const file = event.target.files?.[0]
  if (!file) return
  if (file.size > 2 * 1024 * 1024) { toast.error('文件不能超过 2 MB'); event.target.value = ''; return }
  try { scriptText.value = await file.text(); importPreview.value = []; event.target.value = '' } catch (error) { toastError(error) }
}
function previewImport() { if (!scriptText.value.trim()) { toast.warning('请先输入或导入剧本'); return } importPreview.value = splitScript(scriptText.value) }
function mergeImportEpisode(index) {
  const target = index ? index - 1 : 1
  importPreview.value[target].content = index ? importPreview.value[target].content + importPreview.value[index].content : importPreview.value[index].content + importPreview.value[target].content
  importPreview.value.splice(index, 1)
}
const stylePresets = ref([])
const styleSearch = ref('')
const stylesExpanded = ref(true)
const filteredStyles = computed(() => stylePresets.value.filter(p => `${p.name} ${p.value} ${p.description || ''}`.toLowerCase().includes(styleSearch.value.trim().toLowerCase())).sort((a, b) => Number(stylePreviewNames.has(b.value)) - Number(stylePreviewNames.has(a.value))))
const visibleStyles = computed(() => (styleSearch.value || stylesExpanded.value) ? filteredStyles.value : filteredStyles.value.slice(0, 14))
const selectedStyleDesc = computed(() => stylePresets.value.find(p => p.value === form.value.style)?.description || '')
// 常量数组 label 渲染时求值（语言切换即时生效），value 为逻辑值
const aspectRatioOptions = computed(() => ([
  { label: t('index.ratio.landscape'), value: '16:9' },
  { label: t('index.ratio.portrait'), value: '9:16' },
  { label: t('index.ratio.square'), value: '1:1' },
  { label: t('index.ratio.adaptive'), value: 'adaptive' },
]))
const filters = computed(() => ([
  { label: t('index.status.all'), value: 'all' },
  { label: t('index.status.draft'), value: 'draft' },
  { label: t('index.status.active'), value: 'active' },
  { label: t('index.status.completed'), value: 'completed' },
]))
// 项目状态由用户手动标记（持久化到 dramas.status），不再按内容自动推算
const statusOptions = computed(() => ([
  { label: t('index.status.draft'), value: 'draft' },
  { label: t('index.status.active'), value: 'active' },
  { label: t('index.status.completed'), value: 'completed' },
]))
const statusMenuId = ref(null)

function currentStatus(d) { return d.status || 'draft' }
function projectStatus(d) { return statusOptions.value.find(s => s.value === currentStatus(d))?.label || t('index.status.draft') }
function statusDotClass(d) { return currentStatus(d) === 'active' ? 'on' : currentStatus(d) === 'completed' ? 'done' : '' }

async function setDramaStatus(d, status) {
  statusMenuId.value = null
  if (currentStatus(d) === status) return
  const prev = d.status
  d.status = status
  try {
    await dramaAPI.update(d.id, { status })
  } catch (e) {
    d.status = prev
    toastError(e)
  }
}

function styleLabel(key) {
  return stylePresets.value.find(p => p.value === key)?.name || key || ''
}

// 封面：单色灰阶 + 首字符（状态色只以小圆点出现，封面保持中性）
function coverInitial(d) {
  return String(d.title || '?').trim().slice(0, 1).toUpperCase() || '?'
}

const filteredDramas = computed(() => {
  const keyword = searchKeyword.value.trim().toLowerCase()
  const items = dramas.value.filter((d) => {
    const text = [d.title, d.style, styleLabel(d.style), projectStatus(d)].filter(Boolean).join(' ').toLowerCase()
    const matchesSearch = !keyword || text.includes(keyword)
    const matchesStatus = statusFilter.value === 'all' || currentStatus(d) === statusFilter.value
    return matchesSearch && matchesStatus
  })

  return [...items].sort((a, b) => {
    if (sortMode.value === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN')
    return new Date(b.updated_at || b.updatedAt || 0).getTime() - new Date(a.updated_at || a.updatedAt || 0).getTime()
  })
})

async function load() {
  loading.value = true
  try {
    const [res, presets] = await Promise.all([dramaAPI.list(), stylePresetAPI.list()])
    dramas.value = res.items || []
    stylePresets.value = presets || []
    if (!form.value.style && stylePresets.value.length) {
      form.value.style = stylePresets.value[0].value
    }
  } catch (e) {
    toastError(e)
  } finally {
    loading.value = false
  }
}

async function create() {
  if (!form.value.title?.trim() || creating.value) return
  if (scriptMode.value === 'import' && (!importPreview.value.length || importPreview.value.some(ep => !ep.title.trim() || !ep.content.trim()))) { toast.warning('请先识别分集并检查每集标题和内容'); return }
  creating.value = true
  try {
    const d = scriptMode.value === 'import' ? await dramaAPI.importScript({ ...form.value, episodes: importPreview.value }) : await dramaAPI.create(form.value)
    showCreate.value = false
    navigateTo(`/drama/${d.id}`)
  } catch (e) {
    toastError(e)
  } finally { creating.value = false }
}

async function confirmDelDrama() {
  const d = dramaToDelete.value
  if (!d) return
  try {
    deletingDrama.value = true
    await dramaAPI.del(d.id)
    toast.success(t('index.deleted'))
    dramaToDelete.value = null
    load()
  } catch (e) {
    toastError(e)
  } finally {
    deletingDrama.value = false
  }
}

function getEpisodeNumber(d) {
  const episodes = [...(d.episodes || [])]
  if (!episodes.length) return 1
  episodes.sort((a, b) => Number(a.episode_number || a.episodeNumber || 1) - Number(b.episode_number || b.episodeNumber || 1))
  return Number(episodes[0].episode_number || episodes[0].episodeNumber || 1)
}

function getDramaPath(d) {
  return `/drama/${d.id}`
}

function openDrama(d) {
  activeMenuId.value = null
  navigateTo(getDramaPath(d))
}

function latestEpisodeLabel(d) {
  if (!d.episodes?.length) return t('index.noEpisodes')
  return t('index.episodeN', { n: getEpisodeNumber(d) })
}

function fmtDate(s) {
  if (!s) return ''
  const d = new Date(s)
  const now = new Date()
  const diff = now.getTime() - d.getTime()
  if (diff < 60000) return t('index.time.justNow')
  if (diff < 3600000) return t('index.time.minutesAgo', { n: Math.floor(diff / 60000) })
  if (diff < 86400000) return t('index.time.hoursAgo', { n: Math.floor(diff / 3600000) })
  if (diff < 604800000) return t('index.time.daysAgo', { n: Math.floor(diff / 86400000) })
  return d.toLocaleDateString(locale.value === 'zh' ? 'zh-CN' : locale.value, { month: 'short', day: 'numeric' })
}

onMounted(load)

// ===== 应用内引导（首页）：3 步 — 欢迎 / 新建项目 / AI 配置提醒 =====
const INDEX_TOUR = [
  { element: '#__nuxt', titleKey: 'tour.index.welcome.title', descKey: 'tour.index.welcome.desc' },
  { element: '.nav-link[href="/settings"]', titleKey: 'tour.index.settings.title', descKey: 'tour.index.settings.desc', popoverSide: 'bottom' },
  { element: '.head-actions .btn-primary', titleKey: 'tour.index.create.title', descKey: 'tour.index.create.desc', popoverSide: 'bottom', popoverAlign: 'end' },
]
onMounted(() => setTimeout(() => autoTour('index', INDEX_TOUR, t), 600))
</script>

<style scoped>
.workspace-shortcuts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:4px 0 24px}.workspace-shortcut{display:flex;align-items:center;gap:13px;min-height:92px;padding:17px;border:1px solid var(--border);border-radius:13px;background:var(--bg-1);color:var(--text-1);text-decoration:none;text-align:left;font:inherit;cursor:pointer;transition:border-color .16s,transform .16s}.workspace-shortcut:hover{border-color:var(--accent);transform:translateY(-2px)}.workspace-primary{background:var(--accent-bg);border-color:var(--accent)}.shortcut-icon{display:grid;place-items:center;flex-shrink:0;width:43px;height:43px;border-radius:11px;background:var(--bg-2);color:var(--accent-text)}.workspace-shortcut strong,.workspace-shortcut small{display:block}.workspace-shortcut strong{font-size:14px;color:var(--text-0)}.workspace-shortcut small{margin-top:5px;font-size:11px;line-height:1.5;color:var(--text-3)}.shortcut-arrow{margin-left:auto;flex-shrink:0;color:var(--text-3)}.projects-heading{display:flex;align-items:baseline;gap:10px;margin-bottom:12px}.projects-heading h2{font-size:16px;margin:0;color:var(--text-0)}.projects-heading span{font-size:11px;color:var(--text-3)}@media(max-width:760px){.workspace-shortcuts{grid-template-columns:1fr;gap:8px}.workspace-shortcut{min-height:60px;padding:10px}.shortcut-icon{width:38px;height:38px}}

.page {
  padding: 20px 28px 48px;
  overflow-y: auto;
  height: 100%;
  display: flex;
  flex-direction: column;
  animation: fadeUp 0.35s var(--ease-out) both;
  background: var(--surface-base);
}

/* 紧凑头部：标题 + 副标题 + 统计 + 新建 一行 */
.launcher-head {
  display: flex;
  align-items: center;
  gap: var(--sp-4);
  padding-bottom: var(--sp-4);
}
.head-left { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
.launcher-title {
  font-size: 20px;
  font-weight: 650;
  letter-spacing: -0.02em;
  color: var(--text-0);
  white-space: nowrap;
}
.launcher-sub { color: var(--text-3); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hero-stats { display: flex; gap: var(--sp-2); margin-left: auto; }
.launcher-head .btn { flex-shrink: 0; }
.head-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }

.toolbar {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  margin-bottom: var(--sp-4);
}
.search-box { position: relative; width: 240px; flex: 0 0 auto; }
.search-box svg {
  position: absolute;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--text-3);
  pointer-events: none;
}
.search-box .input {
  padding-left: 34px;
  border-radius: var(--radius-pill);
  border-color: var(--border);
  background: var(--bg-hover);
}
.search-box .input:focus { background: var(--surface-input); }
.chip-row { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 1px; }
.filter-chip {
  appearance: none;
  cursor: pointer;
  padding: 6px 14px;
  border: none;
  border-radius: var(--radius-pill);
  background: var(--overlay-track);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  transition: all 0.16s var(--ease-out);
}
.filter-chip:hover { color: var(--text-0); background: var(--bg-active); }
.filter-chip:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3.5px var(--button-focus);
}
.filter-chip.on { background: var(--inverse-surface); color: var(--on-inverse); }
.sort-select-wrap { margin-left: auto; width: 132px; flex-shrink: 0; }

/* 项目卡片网格 */
.project-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 16px;
}
.project-card {
  position: relative;
  overflow: hidden;
  cursor: pointer;
  animation: fadeUp 0.32s var(--ease-out) both;
  transition: border-color 0.16s var(--ease-out), background 0.16s var(--ease-out);
}
.project-card:hover { border-color: var(--border-strong); }
.project-card:focus-visible {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3.5px var(--button-focus);
}

/* 封面：品牌柔光洗色 + 首字符，状态色只在圆点上出现 */
.project-cover {
  position: relative;
  aspect-ratio: 2.1 / 1;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, var(--accent-bg) 0%, var(--bg-1) 70%);
  border-bottom: 1px solid var(--border);
}
.cover-initial {
  font-size: 30px;
  font-weight: 700;
  color: var(--accent-text);
  opacity: 0.55;
  user-select: none;
}
.cover-ratio {
  position: absolute;
  right: 10px;
  bottom: 8px;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--surface-raised);
  border: 1px solid var(--border);
  color: var(--text-3);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.02em;
  font-family: var(--font-mono);
}
.cover-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface-raised);
  color: var(--text-2);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}
.status-badge { cursor: pointer; transition: background 0.14s var(--ease-out), color 0.14s var(--ease-out); }
.status-badge:hover { color: var(--text-0); background: var(--bg-1); }
.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-3);
}
.status-dot.on { background: var(--success); }
.status-dot.done { background: var(--accent); }
.status-wrap { position: absolute; top: 10px; left: 10px; }

.more-wrap { position: absolute; top: 8px; right: 8px; }
.cover-more {
  width: 30px;
  min-width: 30px;
  height: 30px;
  min-height: 30px;
  background: var(--surface-raised);
  border: 1px solid var(--border);
  color: var(--text-2);
  opacity: 0;
  transition: opacity 0.15s var(--ease-out), color 0.15s var(--ease-out);
}
.cover-more:hover { color: var(--text-0); }
.project-card:hover .cover-more,
.more-wrap:focus-within .cover-more { opacity: 1; }

/* 卡身 */
.project-body { padding: 12px 14px 13px; }
.project-name {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--text-0);
}
.project-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 7px;
  font-size: 11.5px;
  flex-wrap: wrap;
}
.project-foot {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 10px;
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}

/* 骨架卡片 */
.skeleton-card { overflow: hidden; }
.skeleton-cover {
  aspect-ratio: 2.1 / 1;
  background: var(--bg-2);
  animation: skeleton-pulse 1.4s ease-in-out infinite alternate;
}
.skeleton-body { padding: 12px 14px 14px; display: grid; gap: 10px; }
.skeleton-line {
  height: 12px;
  border-radius: 99px;
  background: var(--bg-2);
  animation: skeleton-pulse 1.4s ease-in-out infinite alternate;
}
.skeleton-line.w-60 { width: 60%; }
.skeleton-line.w-40 { width: 40%; }
@keyframes skeleton-pulse { to { opacity: 0.55; } }

/* 空状态吃掉剩余高度 */
.empty-state {
  flex: 1;
  min-height: 240px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius-lg);
  background: var(--surface-raised);
  text-align: center;
}
.empty-icon {
  width: 56px;
  height: 56px;
  border-radius: var(--radius-lg);
  background: var(--bg-2);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-3);
  margin-bottom: 4px;
}
.empty-title { font-size: 14px; font-weight: 600; color: var(--text-1); }
.empty-desc { font-size: 12px; color: var(--text-3); max-width: 240px; line-height: 1.6; }

.create-dialog { width: 900px; max-width: calc(100vw - 32px); max-height: calc(100dvh - 32px); overflow: hidden; }
.create-dialog .dialog-head, .create-dialog .dialog-foot { flex: 0 0 auto; }
.create-dialog .dialog-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.create-dialog .dialog-body > .field { flex-shrink: 0; }
.source-options{display:grid;grid-template-columns:1fr 1fr;gap:8px}.source-options button{border:1px solid var(--border);border-radius:9px;padding:12px;text-align:left;background:var(--bg-1);color:var(--text-1);font-weight:600;cursor:pointer}.source-options button.active{border-color:var(--accent);background:var(--accent-bg);color:var(--accent-text)}.source-options small{display:block;margin-top:5px;font-weight:400;color:var(--text-3)}.script-input{min-height:130px;resize:vertical}.import-preview{padding:12px;border:1px solid var(--border);border-radius:9px}.import-episode{display:flex;flex-direction:column;align-items:flex-start;gap:7px;padding:10px 0;border-top:1px solid var(--border)}.import-episode textarea{width:100%;resize:vertical}
.style-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-rows: max-content; align-content: start; gap: 12px; padding: 3px; }
.style-card { position:relative; min-width:0; aspect-ratio:16 / 9; overflow:hidden; border:2px solid transparent; border-radius:10px; cursor:pointer; text-align:left; color:white; background:#26384a; padding:0; }
.style-card-art { position:absolute; inset:0; background-image:url('/style-gallery.png'); background-size:200% 300%; background-position:0 0; }
.art-animation .style-card-art { background-position:100% 0; }
.art-fantasy .style-card-art { background-position:0 50%; }
.art-3d .style-card-art { background-position:100% 50%; }
.art-ink .style-card-art { background-position:0 100%; }
.art-watercolor .style-card-art { background-position:100% 100%; }
.style-card::after { content:''; position:absolute; inset:35% 0 0; background:linear-gradient(transparent,rgba(0,0,0,.8)); }
.style-card.selected { border-color:var(--accent, #ff8126); box-shadow:0 0 0 2px rgba(255,129,38,.25); }
.style-card:focus-visible { outline:3px solid #ff9a4e; outline-offset:2px; }
.style-card-name { position:absolute; z-index:1; bottom:8px; left:9px; right:6px; font-size:13px; font-weight:600; line-height:1.2; }
.style-expand { align-self:flex-start; padding:4px 0; border:0; color:var(--accent, #ff8126); background:none; cursor:pointer; font-size:12px; }
@media (max-width: 560px) { .style-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } }
.dialog-head-copy { display: flex; flex-direction: column; gap: 2px; }
.dialog-desc { font-size: 12.5px; color: var(--text-3); }
.modal-icon {
  width: 40px;
  height: 40px;
  flex: 0 0 auto;
  border-radius: var(--radius);
  background: var(--accent-bg);
  color: var(--accent);
  display: flex;
  align-items: center;
  justify-content: center;
}
.dialog-form {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.dialog-body { display: flex; flex-direction: column; gap: 16px; }
.field { display: flex; flex-direction: column; gap: 6px; }
.field-label { font-size: 12px; font-weight: 600; color: var(--text-1); }
.required { color: var(--error); }
.field-hint { font-size: 11px; color: var(--text-3); line-height: 1.5; }
.field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }

@media (max-width: 900px) {
  .project-grid { grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
}
@media (max-width: 760px) {
  .page { padding: 16px 16px 40px; }
  .launcher-head { flex-wrap: wrap; }
  .launcher-sub { display: none; }
  .hero-stats { display: none; }
  .toolbar { flex-wrap: wrap; }
  .search-box { width: 100%; flex: 1 1 100%; }
  .sort-select-wrap { margin-left: 0; flex: 1; }
  .project-grid { grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); }
  .field-row { grid-template-columns: 1fr; }
  .dialog-foot { flex-direction: column-reverse; }
  .dialog-foot .btn { width: 100%; }
}
</style>
