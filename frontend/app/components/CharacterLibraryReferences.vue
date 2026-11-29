<template>
  <section class="reference-library" @click.stop>
    <div class="header"><strong>素材组合</strong><span>人物与造型参考共 {{ total }} / 6 张</span></div>
    <p>选择素材作为角色定妆参考；人物、服饰、发型、鞋子和道具会分别说明用途。</p>
    <div class="slots" aria-label="角色素材组合">
      <button v-for="kind in kinds" :key="kind" type="button" class="slot" :class="{active: active === kind}" :aria-pressed="active === kind" @click="active = active === kind ? '' : kind">
        <span>{{ kind }}</span><img v-if="selectedFor(kind)[0]" :src="imageSrc(selectedFor(kind)[0].image_url)" :alt="selectedFor(kind)[0].name" /><span v-else class="plus">＋</span>
        <small>{{ selectedFor(kind).length ? `${selectedFor(kind).length} 张已选` : '选择素材' }}</small>
      </button>
    </div>
    <div v-if="active" class="picker">
      <div class="picker-head"><strong>选择{{ active }}素材</strong><button type="button" @click="active = ''">收起</button></div>
      <input v-model="search" :placeholder="`搜索${active}素材`" :aria-label="`搜索${active}素材`" />
      <div v-if="loading" class="hint">正在加载素材…</div>
      <div v-else-if="!available.length" class="hint">暂无匹配素材，可到资产管理上传。</div>
      <div v-else class="items"><article v-for="item in available" :key="item.id" class="item"><img :src="imageSrc(item.image_url)" :alt="item.name" /><div><strong>{{ item.name }}</strong><small>{{ item.source || '本地素材' }}</small><button type="button" :disabled="busy" @click="toggle(item)">{{ isSelected(item) ? '移除参考' : '添加参考' }}</button></div></article></div>
    </div>
    <p>个人上传的照片可在角色卡“上传参考图”中添加；下方音色可上传或选择 API 音色。</p>
  </section>
</template>
<script setup>
import { assetLibraryAPI, characterAPI } from '~/composables/useApi'
import { characterReferencePaths } from '~/composables/characterReferences'
import { toast } from 'vue-sonner'
const props = defineProps({ character: { type: Object, required: true } })
const emit = defineEmits(['references-updated'])
const kinds = ['人物', '服饰', '发型', '鞋子', '道具']
const active = ref(''), search = ref(''), items = ref([]), bindings = ref([]), busy = ref(false), loading = ref(true)
const paths = computed(() => characterReferencePaths(props.character))
const total = computed(() => new Set([...paths.value, ...bindings.value.map(b => b.image_url)]).size)
const available = computed(() => items.value.filter(x => x.category === active.value && `${x.name} ${x.source || ''}`.toLowerCase().includes(search.value.trim().toLowerCase())))
const imageSrc = path => path.startsWith('/') ? path : `/${path}`
function selectedFor(kind) { return kind === '人物' ? items.value.filter(x => x.category === '人物' && paths.value.includes(x.image_url)) : bindings.value.filter(x => x.category === kind) }
function isSelected(item) { return item.category === '人物' ? paths.value.includes(item.image_url) : bindings.value.some(b => b.asset_id === item.id) }
watch(active, () => { search.value = '' })
async function load() { loading.value = true; try { [items.value, bindings.value] = await Promise.all([assetLibraryAPI.list(), assetLibraryAPI.bindings('character', props.character.id)]) } catch (e) { toast.error(e.message || '素材加载失败') } finally { loading.value = false } }
async function toggle(item) {
  if (busy.value) return
  const selected = isSelected(item)
  if (!selected && total.value >= 6) { toast.error('人物照片和素材参考图合计最多 6 张'); return }
  busy.value = true
  try {
    if (item.category === '人物') {
      const result = await characterAPI.updateReferences(props.character.id, selected ? 'remove' : 'add', [item.image_url], false)
      emit('references-updated', props.character.id, result.reference_images)
    } else if (selected) {
      await assetLibraryAPI.unbind(bindings.value.find(b => b.asset_id === item.id).id)
      bindings.value = await assetLibraryAPI.bindings('character', props.character.id)
    } else {
      await assetLibraryAPI.bind(item.id, 'character', props.character.id)
      bindings.value = await assetLibraryAPI.bindings('character', props.character.id)
    }
    toast.success(selected ? '已移除参考图' : '已添加参考图')
  } catch (e) { toast.error(e.message || '素材操作失败') } finally { busy.value = false }
}
watch(() => props.character.id, load)
onMounted(load)
</script>
<style scoped>
.reference-library{padding:14px;border:1px solid var(--border);border-radius:10px;background:var(--bg-1)}.header,.picker-head{display:flex;justify-content:space-between;gap:10px;align-items:center}.header strong,.picker-head strong{font-size:13px}.header span,.reference-library p,.hint{font-size:11px;color:var(--text-3);line-height:1.5}.reference-library p{margin:8px 0}.slots{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}.slot{min-width:0;background:var(--bg-2);border:1px dashed var(--border);border-radius:8px;padding:6px;color:var(--text-1);cursor:pointer;text-align:left}.slot.active{border-color:var(--accent);background:var(--accent-bg)}.slot>span:first-child,.slot small{display:block;font-size:11px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.slot img,.slot .plus{display:grid;place-items:center;width:100%;aspect-ratio:1;object-fit:cover;border-radius:5px;margin:5px 0;background:var(--bg-1)}.slot .plus{font-size:22px;color:var(--text-3)}.slot small{color:var(--text-3)}.picker{margin-top:12px;padding:10px;border-radius:8px;background:var(--bg-2)}.picker-head button{border:0;background:none;color:var(--accent-text);cursor:pointer}.picker input{box-sizing:border-box;width:100%;margin:8px 0;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg-1);color:var(--text-1)}.items{max-height:240px;overflow:auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.item{display:flex;gap:8px;padding:6px;border:1px solid var(--border);border-radius:7px;background:var(--bg-1)}.item img{width:56px;height:56px;object-fit:cover;border-radius:5px}.item div{min-width:0;display:flex;flex-direction:column;gap:3px}.item strong,.item small{font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.item small{color:var(--text-3)}.item button{border:0;background:transparent;color:var(--accent-text);padding:0;text-align:left;cursor:pointer;font-size:11px}.item button:disabled{opacity:.5}@media(max-width:600px){.slots{grid-template-columns:repeat(3,minmax(0,1fr))}.items{grid-template-columns:1fr}}
</style>
