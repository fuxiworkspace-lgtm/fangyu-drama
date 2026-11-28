<template>
  <div class="references" @click.stop>
    <div class="references-heading">{{ t('episode.asset.referenceCount', { count: paths.length }) }}</div>
    <div v-if="paths.length" class="reference-images">
      <div v-for="(path, index) in paths" :key="path" class="reference-item">
        <img :src="path.startsWith('/') ? path : `/${path}`" :alt="t('episode.asset.referenceNumber', { number: index + 1 })" />
        <button type="button" class="remove" :disabled="busy" :aria-label="t('episode.asset.removeReferenceNumber', { number: index + 1 })" @click.stop="$emit('remove', path)">×</button>
      </div>
    </div>
  </div>
</template>
<script setup>
import { useI18n } from 'vue-i18n'
import { characterReferencePaths } from '~/composables/characterReferences'
const props = defineProps({ character: { type: Object, required: true }, busy: Boolean })
defineEmits(['remove'])
const { t } = useI18n()
const paths = computed(() => characterReferencePaths(props.character))
</script>
<style scoped>
.references{padding:6px 0 3px;min-width:0}.references-heading{font-size:11px;color:var(--text-3);margin-bottom:5px}.reference-images{display:flex;gap:6px;flex-wrap:wrap}.reference-item{position:relative;width:48px;height:48px}.reference-item img{width:100%;height:100%;object-fit:cover;border-radius:6px;border:1px solid var(--border)}.remove{position:absolute;right:-4px;top:-5px;border:0;border-radius:50%;background:#333;color:white;width:18px;height:18px;cursor:pointer;line-height:18px;padding:0}.remove:disabled{opacity:.5;cursor:wait}
</style>
