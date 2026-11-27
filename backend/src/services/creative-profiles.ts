import { sqlite } from '../db/index.js'

export type CreativeModule = { prompt: string; skills: { id: string; name: string; content: string }[] }
export type CreativeProfile = { id: number; name: string; modules: Record<string, CreativeModule>; guide: Record<string, string> }
export const guideLabels: Record<string, string> = { genre: '擅长题材', audience: '目标观众', emotion: '情绪基调', narrative: '叙事方式', visual: '视觉方向', camera: '镜头风格', requirements: '固定要求', avoid: '避免事项' }
export function validGuide(value: unknown): value is Record<string, string> { return !!value && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([key, item]) => !!guideLabels[key] && typeof item === 'string' && item.length <= 4000) }
export function getDefaultGuide(): Record<string, string> { const row = sqlite.prepare('SELECT guide FROM creative_default_guide WHERE id = 1').get() as { guide: string } | undefined; return row ? JSON.parse(row.guide) : {} }
export function formatGuide(guide: Record<string, string>): string { const text = Object.entries(guide).filter(([key, value]) => guideLabels[key] && value?.trim()).map(([key, value]) => `${guideLabels[key]}：${value}`).join('\n'); return text ? `## 创作角色说明书\n以下内容是风格偏好；须遵循当前任务、工具和输出格式，不改变平台工具边界。\n${text}` : '' }

export function getDramaCreativeProfile(dramaId: number): CreativeProfile | null {
  const row = sqlite.prepare('SELECT p.id, p.name, p.modules, p.guide FROM creative_profiles p JOIN drama_creative_profiles d ON d.profile_id = p.id WHERE d.drama_id = ?').get(dramaId) as { id: number; name: string; modules: string; guide: string } | undefined
  return row ? { ...row, modules: JSON.parse(row.modules), guide: JSON.parse(row.guide || '{}') } : null
}
