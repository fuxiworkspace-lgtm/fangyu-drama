<template>
  <aside class="library-panel" aria-label="素材库">
    <header class="library-header"><div><strong>素材库</strong><p>统一管理，可供项目使用</p></div><NuxtLink v-if="!management" to="/assets">资产管理 ↗</NuxtLink></header>
    <div class="library-section-tabs"><span class="active">素材资源</span><button type="button" disabled title="暂未开放">我的作品 · 待开放</button></div>
    <div class="library-types" aria-label="素材类别"><button v-for="item in categories" :key="item" type="button" :class="{ active: category === item }" :aria-pressed="category === item" @click="category = item">{{ item }}</button></div>
    <label class="library-search"><span class="sr-only">搜索素材</span><input v-model="query" placeholder="搜索素材名称" /></label>
    <div v-if="management && category !== '音色'" class="library-upload"><label>素材名称<input v-model="assetName" placeholder="不填写则使用文件名" /></label><label>来源（选填）<input v-model="assetSource" placeholder="例如素材授权来源" /></label><label class="library-upload-button">{{ uploading ? '上传中…' : '上传图片' }}<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="uploading" @change="uploadImage" /></label><p>支持 JPG、PNG、WebP，最大 15 MB。</p></div>
    <div v-if="management && category === '音色'" class="library-upload">
      <label>音色名称<input v-model="newVoice.name" placeholder="例如：温柔女声" /></label>
      <label>语音服务商<select v-model="newVoice.provider"><option value="minimax">MiniMax</option><option value="volcengine">火山引擎</option></select></label>
      <label>音色 ID<input v-model="newVoice.voice_id" placeholder="服务商提供的音色 ID" /></label>
      <label>语音模型<input v-model="newVoice.model" placeholder="例如 speech-2.6-hd" /></label>
      <button class="library-apply" type="button" @click="addVoice">添加 API 音色</button>
    </div>
    <div class="library-filters">
      <div class="library-filters-head"><strong>分类筛选</strong><button type="button" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? '收起' : '展开' }} <span aria-hidden="true">{{ expanded ? '⌃' : '⌄' }}</span></button></div>
      <template v-if="expanded"><div v-for="group in groups" :key="group.name" class="library-filter-row"><span>{{ group.name }}</span><div><button v-for="label in group.items" v-if="category === '音色'" :key="label" type="button" class="library-filter-chip" :class="{ selected: voiceFilters[group.name] === label }" @click="voiceFilters[group.name] = voiceFilters[group.name] === label ? '' : label">{{ label }}</button><span v-for="label in category === '音色' ? [] : group.items" :key="label" class="library-filter-chip">{{ label }}</span></div></div></template>
      <p v-if="category !== '音色'" class="library-hint">画风、性别、题材和年龄筛选待开放</p>
    </div>
    <div v-if="category === '音色'" class="library-results"><article v-for="v in visibleVoices" :key="v.id" class="library-result voice-result"><div class="voice-symbol">♫</div><div><strong>{{ v.name }}</strong><small>{{ v.provider === 'minimax' ? 'MiniMax' : '火山引擎' }} · {{ v.voice_id }}</small><small>在角色的“选择 API 音色”中使用</small></div></article><p v-if="!visibleVoices.length" class="library-empty">暂无匹配音色</p><p class="library-hint">音色 ID 需通过对应语音服务生成参考音频后，才能用于视频。</p></div>
    <div v-else-if="loading" class="library-empty">正在加载素材…</div>
    <div v-else-if="!visibleAssets.length" class="library-empty"><div class="library-empty-icon">{{ category === '音色' ? '♫' : '◇' }}</div><strong>{{ category === '音色' ? '音色库尚未接入' : `暂无${category}素材` }}</strong><p>{{ category === '音色' ? '请继续使用角色卡片上的音色功能。' : '可在资产管理上传图片。' }}</p></div>
    <div v-else class="library-results"><article v-for="item in visibleAssets" :key="item.id" class="library-result"><img :src="'/' + item.image_url.replace(/^\//, '')" :alt="item.name" /><div><strong>{{ item.name }}</strong><small>{{ item.source || '本地上传' }}</small><template v-if="!management && availableTargets.length"><select v-model="targets[item.id]" :aria-label="`为${item.name}选择${targetLabel}`" @change="loadBindings(item)"><option value="">选择{{ targetLabel }}</option><option v-for="target in availableTargets" :key="target.id" :value="target.id">{{ target.name || target.location }}</option></select><template v-if="targets[item.id]"><button v-if="boundItem(item)" class="library-apply" type="button" :disabled="applying === item.id" @click="removeBinding(item)">移除参考</button><button v-else class="library-apply" type="button" :disabled="applying === item.id" @click="applyAsset(item)">{{ item.category === '人物' ? '添加为人物参考图' : '添加为' + item.category + '参考图' }}</button></template></template><small v-else-if="!management">请先在本集添加{{ targetLabel }}</small></div></article></div>
    <footer>{{ management ? '图片素材可跨项目浏览。' : '选择目标后添加参考图，生成图片时会按素材类型使用。' }}</footer>
  </aside>
</template>
<script setup>
import { assetLibraryAPI, characterAPI } from '~/composables/useApi'
import { toast } from 'vue-sonner'
const props = defineProps({ management: Boolean, characters: { type: Array, default: () => [] }, scenes: { type: Array, default: () => [] }, propsItems: { type: Array, default: () => [] } })
const emit = defineEmits(['updated'])
const categories = ['人物', '场景', '服饰', '发型', '鞋子', '道具', '音色']
const category = ref('人物')
const query = ref('')
const assetName = ref('')
const assetSource = ref('')
const assets = ref([])
const voices = ref([])
const newVoice = reactive({ name: '', provider: 'minimax', voice_id: '', model: 'speech-2.6-hd' })
watch(() => newVoice.provider, value => { newVoice.model = value === 'minimax' ? 'speech-2.6-hd' : 'doubao-seed-tts-3.0' })
const voiceFilters = reactive({ 声音: '', 用途: '', 语言: '' })
const visibleVoices = computed(() => voices.value.filter(v => `${v.name} ${v.provider} ${v.voice_id} ${v.language || ''} ${(v.categories || []).join(' ')}`.toLowerCase().includes(query.value.trim().toLowerCase()) && (!voiceFilters.声音 || v.gender === voiceFilters.声音) && (!voiceFilters.用途 || (v.categories || []).includes(voiceFilters.用途)) && (!voiceFilters.语言 || v.language === voiceFilters.语言)))
async function loadVoices() { try { voices.value = await assetLibraryAPI.voices() } catch (e) { toast.error(e.message || '音色库加载失败') } }
async function addVoice() { try { const result = await assetLibraryAPI.addVoice(newVoice); toast.success(result.duplicate ? '该音色已存在' : '音色已添加'); await loadVoices(); newVoice.name = ''; newVoice.voice_id = '' } catch (e) { toast.error(e.message || '添加音色失败') } }
const loading = ref(true)
const uploading = ref(false)
const applying = ref(null)
const targets = reactive({})
const bindings = reactive({})
const targetType = computed(() => ['人物', '服饰', '发型', '鞋子'].includes(category.value) ? 'character' : category.value === '场景' ? 'scene' : 'prop')
const targetLabel = computed(() => targetType.value === 'character' ? '角色' : targetType.value === 'scene' ? '场景' : '道具')
const availableTargets = computed(() => targetType.value === 'character' ? props.characters : targetType.value === 'scene' ? props.scenes : props.propsItems)
const visibleAssets = computed(() => assets.value.filter(a => a.category === category.value && `${a.name} ${a.source || ''}`.toLowerCase().includes(query.value.trim().toLowerCase())))
async function loadAssets() { try { assets.value = await assetLibraryAPI.list() } catch (e) { toast.error(e.message || '素材加载失败') } finally { loading.value = false } }
async function uploadImage(event) {
  const input = event.target; const file = input.files?.[0]; if (!file) return
  uploading.value = true
  try { const result = await assetLibraryAPI.upload(file, assetName.value.trim() || file.name.replace(/\.[^.]+$/, ''), category.value, assetSource.value.trim()); toast.success(result.duplicate ? '图片已存在，未重复添加' : '素材已上传'); assetName.value = ''; await loadAssets() } catch (e) { toast.error(e.message || '上传失败') } finally { uploading.value = false; input.value = '' }
}
async function loadBindings(item) {
  if (!targets[item.id] || item.category === '人物') return
  try { bindings[item.id] = await assetLibraryAPI.bindings(targetType.value, Number(targets[item.id])) } catch (e) { toast.error(e.message || '读取参考素材失败') }
}
function boundItem(item) { return item.category !== '人物' && (bindings[item.id] || []).find(b => b.asset_id === item.id) }
async function applyAsset(item) {
  applying.value = item.id
  try {
    if (item.category === '人物') await characterAPI.updateReferences(Number(targets[item.id]), 'add', [item.image_url], false)
    else { await assetLibraryAPI.bind(item.id, targetType.value, Number(targets[item.id])); await loadBindings(item) }
    toast.success('已添加参考图'); emit('updated')
  } catch (e) { toast.error(e.message || '添加失败') } finally { applying.value = null }
}
async function removeBinding(item) {
  const binding = boundItem(item); if (!binding) return
  applying.value = item.id
  try { await assetLibraryAPI.unbind(binding.id); await loadBindings(item); toast.success('已移除参考图') } catch (e) { toast.error(e.message || '移除失败') } finally { applying.value = null }
}
onMounted(() => { loadAssets(); loadVoices() })
const expanded = ref(true)
const groups = computed(() => category.value === '音色' ? [
  { name: '声音', items: [...new Set(voices.value.map(v => v.gender).filter(Boolean))] },
  { name: '用途', items: [...new Set(voices.value.flatMap(v => v.categories || []))] },
  { name: '语言', items: [...new Set(voices.value.map(v => v.language).filter(Boolean))] },
] : [
  { name: '画风', items: ['写实', '3D', '2D 动画', '通用'] },
  { name: '类型', items: ['角色', '场景', '道具', '服饰', '发型', '鞋子'] },
  { name: '性别', items: ['男', '女', '通用'] },
  { name: '题材', items: ['古装 / 玄幻', '现代', '乡村', '城市', '边关', '年代', '科幻', '通用'] },
  { name: '年龄', items: ['小孩', '青年', '壮年', '中年', '老年'] },
])
</script>
<style scoped>
.library-filter-chip { border: 1px solid transparent; cursor: pointer; font: inherit; }
.library-filter-chip.selected { color: var(--accent-text); border-color: var(--accent); }
.library-panel{min-width:0;padding:18px;border:1px solid var(--border);border-radius:14px;background:var(--bg-1);color:var(--text-1);display:flex;flex-direction:column;gap:14px}.library-header{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}.library-header strong{font-size:16px}.library-header p,.library-hint{font-size:11px;color:var(--text-3);margin:5px 0 0}.library-header a{font-size:12px;color:var(--accent-text);white-space:nowrap;text-decoration:none}.library-section-tabs{display:flex;padding:3px;border-radius:9px;background:var(--bg-2)}button{font:inherit}.library-section-tabs button{flex:1;border:0;padding:8px 4px;border-radius:7px;background:transparent;color:var(--text-2);font-size:12px}.library-section-tabs button.active{background:var(--bg-1);color:var(--text-1);font-weight:650}.library-section-tabs button:disabled{opacity:.55}.library-types{display:flex;gap:6px;flex-wrap:wrap}.library-types button{padding:6px 9px;border:1px solid var(--border);border-radius:8px;color:var(--text-2);background:transparent;cursor:pointer;font-size:12px}.library-types button.active{border-color:var(--accent);color:var(--accent-text);background:var(--accent-bg)}.library-search input{width:100%;box-sizing:border-box;padding:9px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-1);color:var(--text-1);font-size:12px}.library-filters{padding:12px;border-radius:10px;background:var(--bg-2)}.library-filters-head{display:flex;justify-content:space-between;font-size:12px}.library-filters-head button{border:0;background:transparent;color:var(--text-3);cursor:pointer;font-size:11px}.library-filter-row{display:grid;grid-template-columns:38px 1fr;gap:5px;padding-top:11px;font-size:11px;color:var(--text-3)}.library-filter-row div{display:flex;gap:6px;flex-wrap:wrap}.library-filter-chip{color:var(--text-2);padding:2px 5px;border-radius:4px;background:var(--bg-1)}.library-empty{padding:30px 10px;text-align:center;color:var(--text-2);font-size:13px}.library-empty-icon{font-size:28px;color:var(--text-3);margin-bottom:8px}.library-empty p,footer{font-size:11px;line-height:1.6;color:var(--text-3)}footer{margin-top:auto;border-top:1px solid var(--border);padding-top:10px}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
.library-section-tabs span.active{flex:1;text-align:center;padding:8px 4px;border-radius:7px;background:var(--bg-1);color:var(--text-1);font-size:12px;font-weight:650}.library-types button{min-height:34px;transition:background .15s,border-color .15s,color .15s}.library-types button:hover:not(.active){border-color:var(--accent);color:var(--accent-text)}.library-types button.active{font-weight:700;box-shadow:inset 0 0 0 1px var(--accent)}.library-types button:focus-visible,.library-filters-head button:focus-visible,.library-header a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.library-filters-head button{border-radius:6px;padding:4px 7px;margin:-4px -7px}.library-filters-head button:hover{color:var(--accent-text);background:var(--bg-1)}.library-search input:disabled{cursor:not-allowed;opacity:.65}
.library-upload{display:flex;flex-direction:column;gap:7px;font-size:11px;color:var(--text-2)}.library-upload label:not(.library-upload-button){display:flex;flex-direction:column;gap:4px}.library-upload input:not([type=file]),.library-upload select,.library-result select{width:100%;box-sizing:border-box;padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg-1);color:var(--text-1)}.library-upload-button,.library-apply{display:inline-block;text-align:center;border:0;border-radius:8px;padding:8px;background:var(--accent-bg);color:var(--accent-text);font-size:12px;cursor:pointer}.library-upload-button input{display:none}.library-upload p{margin:0;color:var(--text-3)}.library-results{display:grid;gap:9px}.library-result{display:grid;grid-template-columns:72px minmax(0,1fr);gap:9px;padding:8px;border:1px solid var(--border);border-radius:9px}.library-result img{width:72px;height:72px;object-fit:cover;border-radius:6px}.library-result div{min-width:0;display:flex;flex-direction:column;gap:5px;font-size:12px}.library-result small{color:var(--text-3);overflow-wrap:anywhere}.library-apply:disabled{opacity:.5;cursor:not-allowed}
.voice-symbol{display:grid;place-items:center;width:72px;height:72px;border-radius:6px;background:var(--accent-bg);color:var(--accent-text);font-size:25px}
</style>
