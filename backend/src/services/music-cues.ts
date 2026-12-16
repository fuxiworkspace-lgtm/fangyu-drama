import { z } from 'zod'
import { sqlite } from '../db/index.js'

const second = z.number().finite().min(0).max(14400)
const label = z.string().trim().min(1).max(120)
export const musicPlanSchema = z.object({
  enabled: z.boolean(),
  fps: z.number().int().min(1).max(120),
  bpm: z.number().min(20).max(400),
  beatsPerBar: z.number().int().min(1).max(16),
  downbeat: second,
  track: z
    .object({
      path: z.string().regex(/^static\/uploads\/[a-f0-9-]{36}\.(mp3|wav|m4a|aac)$/i),
      name: z.string().max(255),
    })
    .nullable()
    .default(null),
  gain: z.number().min(0).max(1).default(0.25),
  segments: z
    .array(
      z.object({
        name: label,
        net: second.positive(),
        sourceIn: second,
        storyboardId: z.number().int().positive().nullable().optional(),
      }),
    )
    .min(1)
    .max(500),
  cues: z
    .array(
      z.object({
        name: label,
        at: second,
        mode: z.enum(['beat', 'bar', 'exact', 'silence']),
        hold: second.max(60).optional(),
      }),
    )
    .max(1000),
})
export type MusicPlan = z.infer<typeof musicPlanSchema>

// All boundaries are half-open edit frames. Compute each beat from its index to avoid cumulative rounding.
export function calculateCues(plan: MusicPlan) {
  let totalFrames = 0
  const segments = plan.segments.map((segment) => {
    const startFrame = totalFrames
    const count = Math.round(segment.net * plan.fps)
    if (count < 1) throw new Error('每段净长至少为一帧')
    totalFrames += count
    return {
      ...segment,
      startFrame,
      endFrame: totalFrames,
      headFrames: Math.round(segment.sourceIn * plan.fps),
    }
  })
  const frameAt = (index: number) => Math.round((plan.downbeat + (index * 60) / plan.bpm) * plan.fps)
  const cues = plan.cues
    .map((cue, order) => {
      let frame = Math.round(cue.at * plan.fps)
      if (frame >= totalFrames) throw new Error(`「${cue.name}」落在成片结束处或之后`)
      let beatIndex: number | null = null
      if (cue.mode === 'beat' || cue.mode === 'bar') {
        const stride = cue.mode === 'bar' ? plan.beatsPerBar : 1
        const nearest = Math.max(0, Math.round(((cue.at - plan.downbeat) * plan.bpm) / (60 * stride)))
        beatIndex = nearest * stride
        if (frameAt(beatIndex) >= totalFrames) beatIndex -= stride
        if (beatIndex < 0 || frameAt(beatIndex) >= totalFrames)
          throw new Error(`「${cue.name}」没有可用节拍，请调整第一拍或使用原帧`)
        frame = frameAt(beatIndex)
      }
      const segment = segments.find((s) => frame < s.endFrame)!
      const localFrame = frame - segment.startFrame
      const holdFrames =
        cue.mode === 'silence'
          ? Math.min(totalFrames - frame, Math.max(1, Math.round((cue.hold ?? 0.6) * plan.fps)))
          : 0
      return {
        ...cue,
        order,
        frame,
        holdFrames,
        seconds: frame / plan.fps,
        segment: segment.name,
        localFrame,
        sourceFrame: segment.headFrames + localFrame,
        bar: beatIndex === null ? null : Math.floor(beatIndex / plan.beatsPerBar) + 1,
        beat: beatIndex === null ? null : (beatIndex % plan.beatsPerBar) + 1,
      }
    })
    .sort((a, b) => a.frame - b.frame || a.order - b.order)
  return {
    fps: plan.fps,
    bpm: plan.bpm,
    beatsPerBar: plan.beatsPerBar,
    downbeat: plan.downbeat,
    totalFrames,
    segments,
    cues,
  }
}

export function readMusicPlan(episodeId: number) {
  const row = sqlite
    .prepare('SELECT plan, revision FROM episode_music_plans WHERE episode_id = ?')
    .get(episodeId) as { plan: string; revision: number } | undefined
  if (!row) return { plan: null, revision: 0, sheet: null }
  const plan = musicPlanSchema.parse(JSON.parse(row.plan))
  return { plan, revision: row.revision, sheet: plan.enabled ? calculateCues(plan) : null }
}
