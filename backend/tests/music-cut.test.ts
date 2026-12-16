import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { calculateCues } from '../src/services/music-cues.js'
import { renderMusicCut } from '../src/services/music-cut.js'

const encode = process.env.FFMPEG_BIN || 'ffmpeg'
const probe = process.env.FFPROBE_BIN || 'ffprobe'
const available = [encode, probe].every((tool) => spawnSync(tool, ['-version']).status === 0)

test(
  'cuts to edit frames, preserves source sound during a music rest, accepts a silent clip',
  { skip: !available },
  async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'fangyu-music-cut-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const sound = path.join(dir, 'sound.mp4'),
      silent = path.join(dir, 'silent.mp4')
    const music = path.join(dir, 'music.wav'),
      result = path.join(dir, 'output.mp4')
    function run(binary: string, args: string[]) {
      const proc = spawnSync(binary, ['-v', 'error', ...args])
      assert.equal(proc.status, 0, proc.stderr?.toString())
      return proc.stdout
    }
    const color = ['-f', 'lavfi', '-i', 'color=s=64x96:r=25:d=1']
    const sine = (f: number) => ['-f', 'lavfi', '-i', `sine=frequency=${f}:duration=1:sample_rate=48000`]
    run(encode, [...color, ...sine(440), '-c:v', 'libx264', '-c:a', 'aac', sound])
    run(encode, [...color, '-c:v', 'libx264', silent])
    run(encode, [...sine(880), music])

    const sheet: ReturnType<typeof calculateCues> = {
      fps: 25,
      bpm: 100,
      beatsPerBar: 4,
      downbeat: 0,
      totalFrames: 25,
      segments: [
        { name: 'A', sourceIn: 0.2, net: 0.6, headFrames: 5, startFrame: 0, endFrame: 15 },
        { name: 'B', sourceIn: 0, net: 0.4, headFrames: 0, startFrame: 15, endFrame: 25 },
      ],
      cues: [
        {
          name: 'rest',
          at: 0.2,
          mode: 'silence',
          order: 0,
          frame: 5,
          holdFrames: 7,
          seconds: 0.2,
          segment: 'A',
          localFrame: 5,
          sourceFrame: 10,
          bar: null,
          beat: null,
        },
      ],
    }
    await renderMusicCut([sound, silent], sheet, music, 0.5, result)
    assert.equal(
      run(probe, [
        '-select_streams',
        'v:0',
        '-count_frames',
        '-show_entries',
        'stream=nb_read_frames',
        '-of',
        'csv=p=0',
        result,
      ])
        .toString()
        .trim(),
      '25',
    )
    const pcm = run(encode, ['-i', result, '-map', '0:a', '-ar', '8000', '-ac', '1', '-f', 's16le', '-'])
    function level(start: number, frequency: number) {
      let real = 0,
        imag = 0
      for (let i = 0; i < 800; i++) {
        const sample = pcm.readInt16LE(2 * (Math.round(start * 8000) + i))
        const phase = (2 * Math.PI * frequency * i) / 8000
        real += sample * Math.cos(phase)
        imag += sample * Math.sin(phase)
      }
      return Math.hypot(real, imag) / 400
    }
    assert.ok(level(0.04, 880) > 200)
    assert.ok(level(0.3, 880) < 5 && level(0.3, 440) > 500)
    assert.ok(level(0.72, 880) > 200 && level(0.72, 440) < 5)
  },
)
