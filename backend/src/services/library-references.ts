import { sqlite } from '../db/index.js'

export type LibraryReference = { id: number; asset_id: number; target_type: string; target_id: number; category: string; name: string; image_url: string }

export function libraryReferences(type: 'character' | 'scene' | 'prop', targetId: number): LibraryReference[] {
  return sqlite.prepare(`SELECT b.id,b.asset_id,b.target_type,b.target_id,a.category,a.name,a.image_url FROM asset_library_bindings b JOIN asset_library a ON a.id=b.asset_id WHERE b.target_type=? AND b.target_id=? ORDER BY b.id`).all(type, targetId) as LibraryReference[]
}

export function combineLibraryReferences(prompt: string, identity: string[], refs: LibraryReference[], target: 'character' | 'scene' | 'prop') {
  const images = [...new Set([...identity, ...refs.map(r => r.image_url)])]
  if (images.length > 6) throw new Error('参考图片总数最多 6 张，请先移除部分人物或素材参考图')
  if (!refs.length) return { prompt, images }
  const notes = refs.map(ref => {
    const index = images.indexOf(ref.image_url) + 1
    const purpose = ref.category === '服饰' ? '只参考服装款式、材质和颜色，忽略图中人物的身份及其他部位' : ref.category === '发型' ? '只参考发型与发色，忽略图中人物的脸及其他部位' : ref.category === '鞋子' ? '只参考鞋子的款式、材质和颜色' : target === 'scene' ? '参考场景布局、环境与材质，按剧本要求调整，不包含人物' : '参考道具外形与材质'
    return `第${index}张参考图（${ref.category}：${ref.name}）：${purpose}。`
  })
  return { prompt: `${prompt}\n\n参考图用途（按图片顺序）：\n${identity.length ? `前${identity.length}张为人物身份参考，保持人物面貌一致。\n` : ''}${notes.join('\n')}`, images }
}
