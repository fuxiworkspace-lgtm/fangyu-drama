export const stylePreviewNames = new Set(["heritage-paper-shadow", "2d-animation", "2d-chibi", "2d-cinema", "3d-cute", "3d-fantasy", "3d-realism", "3d-to-2d", "action-anime", "american-2d", "american-3d", "american-comic", "american-warm", "basketball-2d", "bold-line-2d", "chinese-suspense", "clay-stop-motion", "cozy-cartoon", "cyberpunk", "dark-manga", "detective-2d", "eerie-horror-2d", "epic-cinema", "fantasy-2d", "figurine-stop-motion", "gongbi-2d", "graphic-pop-comic", "high-contrast-manga", "hk-nineties", "ink-chinese", "japanese-3d", "korean-2d", "live-american-vintage", "live-hk-wuxia", "live-palace", "live-period", "live-realism", "low-poly-3d", "mobile-game-3d", "modern-urban", "monochrome-film", "nineties-drama", "ocean-adventure", "period-drama", "period-romance", "pixel-art", "plush-stop-motion", "republican-nostalgia", "retro-2d", "retro-handdrawn", "retro-shojo", "rubber-hose", "shojo-manga", "simple-drawing", "simple-line-2d", "stop-motion", "teal-orange", "urban-night", "urban-romance", "urban-supernatural", "vintage-war", "warm-handdrawn", "watercolor-2d", "xianxia-fantasy", "youth-film"])
export function stylePreview(p) {
  return stylePreviewNames.has(p.value) ? { backgroundImage: `url(/style-previews/${p.value}.webp)`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}
}
export function styleCategory(p) {
  const s = `${p.name} ${p.value}`.toLowerCase()
  if (/剪纸灯影|水墨|国风|gongbi|ink|guofeng/.test(s)) return 'art-ink'
  if (/水彩|watercolor|storybook/.test(s)) return 'art-watercolor'
  if (/3d|定格|clay|plush|stop-motion/.test(s)) return 'art-3d'
  if (/奇幻|玄幻|仙侠|fantasy|xianxia/.test(s)) return 'art-fantasy'
  if (/2d|动画|漫画|anime|comic|manga|webtoon|pixel/.test(s)) return 'art-animation'
  return 'art-live'
}
