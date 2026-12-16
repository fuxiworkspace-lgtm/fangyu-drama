import { createHash } from 'node:crypto'
import { sqlite } from '../db/index.js'
import { activeStoryboardEpisodes } from './storyboard-active.js'

type Kind = 'script' | 'storyboard'
type Version = { id: number; episode_id: number; kind: Kind; state: string; payload: string; baseline: string; created_at: string; updated_at: string }
const get = (id: number) => sqlite.prepare('SELECT * FROM creative_versions WHERE id = ?').get(id) as Version | undefined
const stamp = () => new Date().toISOString()
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export function captureCurrent(episodeId: number, kind: Kind): any {
  const episode = sqlite.prepare('SELECT id, content, script_content, duration FROM episodes WHERE id = ? AND deleted_at IS NULL').get(episodeId) as any
  if (!episode) throw new Error('剧集不存在')
  if (kind === 'script') return { script_content: episode.script_content, source_content: episode.content }
  const rows = sqlite.prepare('SELECT * FROM storyboards WHERE episode_id = ? ORDER BY id').all(episodeId) as any[]
  const chars = sqlite.prepare('SELECT sc.* FROM storyboard_characters sc JOIN storyboards s ON s.id = sc.storyboard_id WHERE s.episode_id = ? ORDER BY sc.storyboard_id, sc.character_id').all(episodeId)
  const props = sqlite.prepare('SELECT sp.* FROM storyboard_props sp JOIN storyboards s ON s.id = sp.storyboard_id WHERE s.episode_id = ? ORDER BY sp.storyboard_id, sp.prop_id').all(episodeId)
  return { rows, chars, props, duration: episode.duration, script_content: episode.script_content, source_content: episode.content }
}
export function createDraft(episodeId: number, kind: Kind, maxDuration?: number) {
  const current = captureCurrent(episodeId, kind); const now = stamp()
  const payload = kind === 'script' ? { script_content: null } : { shots: [], ...(maxDuration ? { max_duration: maxDuration } : {}) }
  return Number(sqlite.prepare('INSERT INTO creative_versions (episode_id, kind, state, payload, baseline, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(episodeId, kind, 'generating', JSON.stringify(payload), digest(current), now, now).lastInsertRowid)
}
export function writeScriptDraft(id: number, episodeId: number, content: string) {
  const version = get(id)
  if (!version || version.episode_id !== episodeId || version.kind !== 'script' || version.state !== 'generating') throw new Error('剧本草稿不可写入')
  sqlite.prepare('UPDATE creative_versions SET payload = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ script_content: content }), stamp(), id)
}
export function writeStoryboardDraft(id: number, episodeId: number, shots: any[], replace: boolean) {
  const version = get(id)
  if (!version || version.episode_id !== episodeId || version.kind !== 'storyboard' || version.state !== 'generating') throw new Error('分镜草稿不可写入')
  // 草稿天然从空开始：不再让模型反复传 replace_existing 清空已保存批次。
  const payload = JSON.parse(version.payload)
  const previous = payload.shots as any[]
  const byNumber = new Map(previous.map((s: any) => [s.shot_number, s]))
  for (const shot of shots) if (!byNumber.has(shot.shot_number)) byNumber.set(shot.shot_number, shot)
  sqlite.prepare('UPDATE creative_versions SET payload = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ ...payload, shots: [...byNumber.values()].sort((a: any, b: any) => a.shot_number - b.shot_number) }), stamp(), id)
}
export function createStoryboardContinuation(episodeId: number, sourceId: number) {
  const source = get(sourceId)
  if (!source || source.episode_id !== episodeId || source.kind !== 'storyboard' || !['failed', 'generating'].includes(source.state)) throw new Error('只能续写本集的未完成分镜草稿')
  if (source.baseline !== digest(captureCurrent(episodeId, 'storyboard'))) throw new Error('正式内容或剧本已变化，请重新完整拆分，避免混用旧草稿')
  const sourcePayload = JSON.parse(source.payload)
  const shots = sourcePayload.shots
  if (!Array.isArray(shots) || !shots.length) throw new Error('该草稿没有可续写的分镜')
  const numbers = shots.map((s: any) => s.shot_number).sort((a: number, b: number) => a - b)
  if (numbers.some((n: number, i: number) => !Number.isInteger(n) || n !== i + 1)) throw new Error('草稿分镜编号不连续，请先检查草稿后重新拆分')
  const maxDuration = sourcePayload.max_duration || (shots.some((s: any) => Number(s.duration) > 15) ? 30 : 15)
  const id = createDraft(episodeId, 'storyboard')
  sqlite.prepare('UPDATE creative_versions SET payload = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ shots, max_duration: maxDuration }), stamp(), id)
  return { id, count: shots.length, maxDuration }
}
export function getStoryboardDraftShots(id: number, episodeId: number) {
  const version = get(id)
  if (!version || version.episode_id !== episodeId || version.kind !== 'storyboard' || version.state !== 'generating') throw new Error('分镜草稿不可读取')
  return JSON.parse(version.payload).shots as any[]
}
export function finishDraft(id: number, successful: boolean) {
  const version = get(id); if (!version || version.state !== 'generating') return false
  const payload = JSON.parse(version.payload)
  const hasContent = version.kind === 'script' ? !!payload.script_content?.trim() : !!payload.shots?.length
  const ready = successful && hasContent
  sqlite.prepare('UPDATE creative_versions SET state = ?, updated_at = ? WHERE id = ?').run(ready ? 'draft' : 'failed', stamp(), id)
  return ready
}
export function storyboardDraftCount(id: number) {
  const version = get(id)
  if (!version || version.kind !== 'storyboard') return 0
  const shots = JSON.parse(version.payload).shots
  return Array.isArray(shots) ? shots.length : 0
}
export function listVersions(episodeId: number, kind: Kind) {
  return (sqlite.prepare('SELECT * FROM creative_versions WHERE episode_id = ? AND kind = ? ORDER BY id DESC').all(episodeId, kind) as Version[]).map(v => ({ ...v, payload: JSON.parse(v.payload) }))
}
export function updateEpisodeWithScriptHistory(episodeId: number, updates: Record<string, any>) {
  const columns = ['content', 'script_content', 'script_note', 'title', 'description', 'status', 'resolution'].filter(key => Object.hasOwn(updates, key))
  return sqlite.transaction(() => {
    const current = captureCurrent(episodeId, 'script')
    const ts = stamp()
    if (updates.script_content !== current.script_content) sqlite.prepare('INSERT INTO creative_versions (episode_id, kind, state, payload, baseline, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(episodeId, 'script', 'history', JSON.stringify(current), '', ts, ts)
    sqlite.prepare(`UPDATE episodes SET ${columns.map(c => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...columns.map(c => updates[c]), ts, episodeId)
  })()
}
const shotColumns = ['scene_id','title','location','time','shot_type','angle','movement','result','atmosphere','image_prompt','video_prompt','bgm_prompt','sound_effect','description','duration']
function replaceWithDraft(episodeId: number, shots: any[]) {
  const episode = sqlite.prepare('SELECT drama_id FROM episodes WHERE id = ?').get(episodeId) as { drama_id: number }
  for (const shot of shots) {
    const refs: [string, string, string, number[]][] = [
      ['scenes', 'episode_scenes', 'scene_id', shot.scene_id == null ? [] : [shot.scene_id]],
      ['characters', 'episode_characters', 'character_id', shot.character_ids || []],
      ['props', 'episode_props', 'prop_id', shot.prop_ids || []],
    ]
    for (const [table, links, column, ids] of refs) for (const id of new Set(ids)) {
      if (!sqlite.prepare(`SELECT id FROM ${table} WHERE id = ? AND drama_id = ? AND deleted_at IS NULL`).get(id, episode.drama_id)) throw new Error('草稿引用的素材已删除或不属于当前项目，请重新生成')
      if (!sqlite.prepare(`SELECT 1 FROM ${links} WHERE episode_id = ? AND ${column} = ?`).get(episodeId, id)) sqlite.prepare(`INSERT INTO ${links} (episode_id, ${column}, created_at) VALUES (?, ?, ?)`).run(episodeId, id, stamp())
    }
  }
  removeStoryboards(episodeId)
  const insert = sqlite.prepare(`INSERT INTO storyboards (episode_id, storyboard_number, ${shotColumns.join(',')}, created_at, updated_at) VALUES (${Array(shotColumns.length + 4).fill('?').join(',')})`)
  for (const shot of shots) {
    const now = stamp(); const id = Number(insert.run(episodeId, shot.shot_number, ...shotColumns.map(c => shot[c] ?? (c === 'duration' ? 10 : null)), now, now).lastInsertRowid)
    for (const charId of new Set<number>(shot.character_ids || [])) sqlite.prepare('INSERT INTO storyboard_characters (storyboard_id, character_id) VALUES (?, ?)').run(id, charId)
    for (const propId of new Set<number>(shot.prop_ids || [])) sqlite.prepare('INSERT INTO storyboard_props (storyboard_id, prop_id) VALUES (?, ?)').run(id, propId)
  }
  sqlite.prepare('UPDATE episodes SET duration = ?, updated_at = ? WHERE id = ?').run(Math.ceil(shots.reduce((n, s) => n + (s.duration || 10), 0) / 60), stamp(), episodeId)
}
function removeStoryboards(episodeId: number) {
  sqlite.prepare('DELETE FROM storyboard_characters WHERE storyboard_id IN (SELECT id FROM storyboards WHERE episode_id = ?)').run(episodeId)
  sqlite.prepare('DELETE FROM storyboard_props WHERE storyboard_id IN (SELECT id FROM storyboards WHERE episode_id = ?)').run(episodeId)
  sqlite.prepare('DELETE FROM storyboards WHERE episode_id = ?').run(episodeId)
}
function restoreSnapshot(episodeId: number, snapshot: any) {
  removeStoryboards(episodeId)
  for (const row of snapshot.rows) {
    const columns = Object.keys(row)
    sqlite.prepare(`INSERT INTO storyboards (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`).run(...columns.map(k => row[k]))
  }
  for (const row of snapshot.chars) sqlite.prepare('INSERT INTO storyboard_characters (storyboard_id, character_id) VALUES (?, ?)').run(row.storyboard_id, row.character_id)
  for (const row of snapshot.props) sqlite.prepare('INSERT INTO storyboard_props (storyboard_id, prop_id) VALUES (?, ?)').run(row.storyboard_id, row.prop_id)
  sqlite.prepare('UPDATE episodes SET duration = ?, updated_at = ? WHERE id = ?').run(snapshot.duration, stamp(), episodeId)
}
export function applyVersion(id: number, episodeId: number, options: { allowIncomplete?: boolean; allowChangedBaseline?: boolean } = {}) {
  return sqlite.transaction(() => {
    const version = get(id)
    if (!version || version.episode_id !== episodeId) throw new Error('版本不存在或不可采用')
    const incomplete = version.state === 'failed' || (version.state === 'generating' && version.kind === 'storyboard')
    if (!['draft', 'history', 'applied'].includes(version.state) && !(incomplete && options.allowIncomplete)) throw new Error('版本不存在或不可采用')
    if (version.kind === 'storyboard' && activeStoryboardEpisodes.has(String(episodeId))) throw new Error('当前集正在生成分镜，请等待完成后再切换版本')
    if (version.kind === 'storyboard' && sqlite.prepare("SELECT 1 FROM sys_task WHERE status = 'processing' AND storyboard_id IN (SELECT id FROM storyboards WHERE episode_id = ?) LIMIT 1").get(episodeId)) throw new Error('当前分镜仍有进行中的生成任务，请等待任务结束后再切换版本')
    const current = captureCurrent(episodeId, version.kind)
    if (version.state === 'draft' && !options.allowChangedBaseline && digest(current) !== version.baseline) throw new Error('正式内容在生成期间发生变化，请重新生成以避免覆盖新修改')
    const ts = stamp()
    sqlite.prepare('INSERT INTO creative_versions (episode_id, kind, state, payload, baseline, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(episodeId, version.kind, 'history', JSON.stringify(current), '', ts, ts)
    const payload = JSON.parse(version.payload)
    if (version.state !== 'history' && (version.kind === 'script' ? !payload.script_content?.trim() : !Array.isArray(payload.shots) || !payload.shots.length)) throw new Error('该草稿没有可使用的内容')
    if (version.kind === 'script') sqlite.prepare('UPDATE episodes SET script_content = ?, updated_at = ? WHERE id = ?').run(payload.script_content, ts, episodeId)
    else if (version.state !== 'history') replaceWithDraft(episodeId, payload.shots)
    else restoreSnapshot(episodeId, payload)
    if (version.state === 'draft' || incomplete) sqlite.prepare("UPDATE creative_versions SET state = 'applied', updated_at = ? WHERE id = ?").run(ts, id)
  })()
}
