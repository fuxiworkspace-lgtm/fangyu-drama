import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { Hono } from 'hono'
import sharp from 'sharp'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tail-frame-'))
process.env.SQLITE_PATH = path.join(root, 'test.sqlite')
process.env.HUOBAO_DATA_DIR = root
process.env.MYSQL_AUTO_IMPORT = 'false'
const { sqlite } = await import('../src/db/index.js')
const { default: route } = await import('../src/routes/storyboards.js')
const app = new Hono().route('/storyboards', route)
const stamp = new Date().toISOString()
sqlite.prepare('INSERT INTO dramas (id,title,created_at,updated_at) VALUES (1,?,?,?)').run('测试', stamp, stamp)
sqlite.prepare('INSERT INTO episodes (id,drama_id,episode_number,title,created_at,updated_at) VALUES (1,1,1,?,?,?)').run('测试', stamp, stamp)
sqlite.prepare('INSERT INTO storyboards (id,episode_id,storyboard_number,video_url,created_at,updated_at) VALUES (1,1,1,?,?,?)').run('static/videos/sample.mp4', stamp, stamp)
await fs.mkdir(path.join(root, 'static/videos'), { recursive: true })
const require = createRequire(import.meta.url)
execFileSync(require('ffmpeg-static'), ['-loglevel','error','-f','lavfi','-i','color=c=red:s=64x64:r=10:d=1','-pix_fmt','yuv420p','-y',path.join(root, 'static/videos/sample.mp4')])
sqlite.prepare('INSERT INTO storyboards (id,episode_id,storyboard_number,video_url,created_at,updated_at) VALUES (2,1,2,?,?,?)').run('static/videos/audio-longer.mp4', stamp, stamp)
execFileSync(require('ffmpeg-static'), ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:r=10:d=1', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.3', '-vf', "drawbox=x=0:y=0:w=iw:h=ih:color=red:t=fill:enable='gte(t,0.5)'", '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', path.join(root, 'static/videos/audio-longer.mp4')])

test('extracts a local video tail frame and rejects missing shots', async () => {
  const response = await app.request('/storyboards/1/tail-frame', { method: 'POST' })
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
  const result = (await response.json() as any).data
  assert.match(result.path, /^static\/images\/tail-.*\.jpg$/)
  assert.ok((await fs.stat(path.join(root, result.path))).size > 0)
  assert.equal((await app.request('/storyboards/999/tail-frame', { method: 'POST' })).status, 400)
})
test('extracts the last video frame when audio continues past the picture', async () => {
  const response = await app.request('/storyboards/2/tail-frame', { method: 'POST' })
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
  const result = (await response.json() as any).data
  const { data } = await sharp(path.join(root, result.path)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  assert.ok(data[0] > 200 && data[2] < 80, `预期最后一帧为红色，实际 RGB: ${data[0]}, ${data[1]}, ${data[2]}`)
})
test.after(async () => { sqlite.close(); await fs.rm(root, { recursive: true, force: true }) })
