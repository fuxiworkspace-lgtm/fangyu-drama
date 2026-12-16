import fs from 'node:fs/promises'
import { ffmpeg } from '../utils/ffmpeg.js'
import type { MusicPlan, calculateCues } from './music-cues.js'

type Sheet = ReturnType<typeof calculateCues>
function probe(file: string) {
  return new Promise<import('fluent-ffmpeg').FfprobeData>((resolve, reject) =>
    ffmpeg.ffprobe(file, (err, data) => (err ? reject(err) : resolve(data))),
  )
}

/** Render the saved edit-frame plan. Original sound is trimmed with its picture; silence cues attenuate only the music. */
export async function renderMusicCut(
  files: string[],
  sheet: Sheet,
  soundtrack: string | null,
  gain: MusicPlan['gain'],
  output: string,
) {
  if (!files.length || files.length !== sheet.segments.length) throw new Error('每个成片段落须对应一个视频')
  const cmd = ffmpeg()
  const filters: string[] = []
  let width = 0,
    height = 0
  const fps = sheet.fps
  for (const [i, file] of files.entries()) {
    const info = await probe(file)
    const video = info.streams.find((s) => s.codec_type === 'video')
    if (!video?.width || !video.height) throw new Error(`第${i + 1}段没有可读视频画面`)
    if (!i) {
      width = Math.ceil(video.width / 2) * 2
      height = Math.ceil(video.height / 2) * 2
    }
    const { headFrames, endFrame, startFrame, name } = sheet.segments[i]
    const frames = endFrame - startFrame
    const start = headFrames / fps,
      end = (headFrames + frames) / fps
    const length = Number(video.duration) || Number(info.format.duration)
    if (!Number.isFinite(length) || length + 0.001 < end)
      throw new Error(`「${name}」素材不足 ${end.toFixed(3)} 秒，请调整源入点或净长`)
    cmd.input(file)
    filters.push(
      `[${i}:v:0]setpts=PTS-STARTPTS,fps=${fps},trim=start_frame=${headFrames}:end_frame=${headFrames + frames},setpts=PTS-STARTPTS,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[v${i}]`,
    )
    const audio = info.streams.some((s) => s.codec_type === 'audio')
    const input = audio
      ? `[${i}:a:0]asetpts=PTS-STARTPTS,atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS,aresample=48000`
      : 'anullsrc=r=48000:cl=stereo'
    filters.push(
      `${input},aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=duration=${frames / fps}[a${i}]`,
    )
  }
  const labels = files.map((_, i) => `[v${i}][a${i}]`).join('')
  filters.push(`${labels}concat=n=${files.length}:v=1:a=1[picture][original]`)
  let audioOut = 'original'
  if (soundtrack) {
    const info = await probe(soundtrack)
    if (!info.streams.some((s) => s.codec_type === 'audio')) throw new Error('配乐文件没有音轨')
    cmd.input(soundtrack)
    const mute = sheet.cues
      .filter((c) => c.holdFrames)
      .map((c) => `(gte(t,${c.frame / fps})*lt(t,${(c.frame + c.holdFrames) / fps}))`)
    const volume = mute.length ? `if(gt(${mute.join('+')},0),0,${gain})` : String(gain)
    // Evaluate transitions on 1 ms audio blocks, shorter than one frame at all supported rates.
    const blockSize = mute.length ? ',asetnsamples=n=48:p=0' : ''
    filters.push(
      `[${files.length}:a:0]asetpts=PTS-STARTPTS,aresample=48000${blockSize},volume='${volume}':eval=frame[music]`,
      '[original][music]amix=inputs=2:normalize=0:duration=first[mixed]',
    )
    audioOut = 'mixed'
  }
  try {
    await new Promise<void>((resolve, reject) =>
      cmd
        .complexFilter(filters)
        .outputOptions([
          '-map [picture]',
          `-map [${audioOut}]`,
          '-c:v libx264',
          '-c:a aac',
          '-ar 48000',
          '-movflags +faststart',
          `-t ${sheet.totalFrames / fps}`,
        ])
        .output(output)
        .on('end', () => resolve())
        .on('error', reject)
        .run(),
    )
  } catch (error) {
    await fs.rm(output, { force: true })
    throw error
  }
}
