<template>
  <div class="shell">
    <aside class="sidebar" aria-label="主导航">
      <NuxtLink to="/" class="sidebar-brand" aria-label="房语漫剧首页"><span>房</span></NuxtLink>
      <nav class="sidebar-nav">
        <NuxtLink to="/" class="side-link" :class="{ active: route.path === '/' || route.path.startsWith('/drama/') }"><LayoutGrid :size="21" /><span>{{ t('layout.nav.projects') }}</span></NuxtLink>
        <NuxtLink to="/assets" class="side-link" :class="{ active: route.path === '/assets' }"><Database :size="21" /><span>{{ locale === 'zh' ? '资产管理' : 'Assets' }}</span></NuxtLink>
        <NuxtLink to="/settings" class="side-link" :class="{ active: route.path === '/settings' }"><Settings :size="21" /><span>{{ t('layout.nav.settings') }}</span></NuxtLink>
      </nav>
    </aside>
    <div class="workspace">
      <header class="header"><div class="brand-text"><strong>房语漫剧</strong><span>FANGYU DRAMA · 创作工作台</span></div><div class="header-right"><a class="github-link" href="https://github.com/fuxiworkspace-lgtm/fangyu-drama" target="_blank" rel="noopener" aria-label="GitHub" title="GitHub"><Github :size="17" /></a><ThemeToggle /><LocaleSwitcher /></div></header>
      <div v-if="missingConfigLabels.length" class="config-banner"><TriangleAlert :size="14" /><span>{{ t('layout.banner.missing', { types: missingConfigLabels.join(t('common.listJoin')) }) }}</span><NuxtLink to="/settings" class="config-banner-link">{{ t('layout.banner.goSettings') }}</NuxtLink></div>
      <main class="content"><slot /></main>
    </div>
  </div>
</template>

<script setup>
import { LayoutGrid, Settings, TriangleAlert, Github, Database } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { aiConfigAPI } from '~/composables/useApi'

const { t, locale } = useI18n()
const route = useRoute()

// 渲染时求值，语言切换即时生效（不能模块级常量固化）
const SERVICE_TYPE_LABELS = computed(() => ({
  text: t('common.serviceType.text'),
  image: t('common.serviceType.image'),
  video: t('common.serviceType.video'),
}))
const missingConfigLabels = ref([])

async function checkAiConfigs() {
  try {
    const configs = await aiConfigAPI.list()
    const labels = SERVICE_TYPE_LABELS.value
    missingConfigLabels.value = Object.entries(labels)
      .filter(([type]) => !configs.some(c => c.service_type === type && c.is_active))
      .map(([, label]) => label)
  } catch { /* 配置检查失败不阻塞页面 */ }
}

onMounted(checkAiConfigs)
// 设置页保存配置后返回时重新检查(布局跨页面复用,onMounted 只触发一次)
watch(() => route.path, checkAiConfigs)
// 切换界面语言时横幅中已拼接的类型文案需要重算
watch(locale, checkAiConfigs)
</script>

<style scoped>
.shell{display:flex;height:100vh;min-height:0;overflow:hidden;background:var(--bg-base)}.sidebar{width:94px;flex-shrink:0;display:flex;flex-direction:column;align-items:center;gap:24px;padding:18px 8px;box-sizing:border-box;background:var(--header-bg);border-right:1px solid var(--border);z-index:10}.sidebar-brand{display:grid;place-items:center;width:44px;height:44px;border-radius:14px;background:var(--accent-bg);color:var(--accent-text);text-decoration:none;font-size:20px;font-weight:800}.sidebar-nav{display:flex;flex-direction:column;gap:8px;width:100%}.side-link{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;min-height:66px;padding:5px;border-radius:12px;text-decoration:none;color:var(--text-2);font-size:12px;font-weight:600;transition:background .16s,color .16s}.side-link:hover{background:var(--bg-hover);color:var(--text-0)}.side-link.active{background:var(--accent-bg);color:var(--accent-text)}.side-link:focus-visible,.sidebar-brand:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.workspace{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column}.header{height:60px;flex-shrink:0;display:flex;align-items:center;justify-content:space-between;padding:0 26px;background:var(--header-bg);border-bottom:1px solid var(--border)}.brand-text{display:flex;align-items:baseline;gap:12px;color:var(--text-0)}.brand-text strong{font-size:15px;color:var(--accent-text)}.brand-text span{font-size:10px;letter-spacing:.08em;color:var(--text-3)}.header-right{display:flex;align-items:center;gap:3px}.github-link{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;color:var(--text-2)}.github-link:hover{background:var(--bg-hover);color:var(--text-0)}.config-banner{display:flex;align-items:center;gap:8px;padding:8px 24px;flex-shrink:0;font-size:12px;color:var(--warn-text);background:var(--warn-bg);border-bottom:1px solid var(--warn-border)}.config-banner-link{margin-left:auto;color:var(--warn-link);white-space:nowrap}.content{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column}@media(max-width:640px){.sidebar{width:64px;padding:12px 5px;gap:15px}.side-link{font-size:10px;min-height:57px;gap:4px}.sidebar-brand{width:38px;height:38px}.header{padding:0 12px}.brand-text span{display:none}.config-banner{padding:8px;font-size:11px}}
</style>
