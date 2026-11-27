import { sqlite } from '../db/index.js'

export type CreativeModule = { prompt: string; skills: { id: string; name: string; content: string }[] }
export type CreativeProfile = { id: number; name: string; modules: Record<string, CreativeModule> }

export function getDramaCreativeProfile(dramaId: number): CreativeProfile | null {
  const row = sqlite.prepare('SELECT p.id, p.name, p.modules FROM creative_profiles p JOIN drama_creative_profiles d ON d.profile_id = p.id WHERE d.drama_id = ?').get(dramaId) as { id: number; name: string; modules: string } | undefined
  return row ? { ...row, modules: JSON.parse(row.modules) } : null
}
