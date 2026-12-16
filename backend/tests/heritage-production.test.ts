import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Hono } from 'hono'

test('heritage director is opt-in; cue sheets survive reload and keep action frames across segment boundaries', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fangyu-heritage-'))
  process.env.SQLITE_PATH = path.join(dir, 'db.sqlite')
  process.env.WORKSPACE_PATH = path.resolve('workspace')
  const { sqlite, initDb } = await import('../src/db/index.js')
  t.after(() => {
    sqlite.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const { default: profiles } = await import('../src/routes/creative-profiles.js')
  const { default: music } = await import('../src/routes/music-cues.js')
  const app = new Hono().route('/api/v1/creative-profiles', profiles).route('/api/v1/episodes', music)
  const call = (route: string, method = 'GET', body?: unknown) =>
    app.request('/api/v1/' + route, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  sqlite.exec(
    "INSERT INTO dramas(title,created_at,updated_at) VALUES ('demo','now','now'); INSERT INTO episodes(drama_id,episode_number,title,created_at,updated_at) VALUES (1,1,'demo','now','now')",
  )
  const read = async (res: Response) => {
    const json = (await res.json()) as any
    assert.equal(res.status, 200, JSON.stringify(json))
    return json.data
  }
  const director = await read(
    await call('creative-profiles', 'POST', { name: '灯影', template: 'heritage-director' }),
  )
  for (const [agent, count] of Object.entries({
    script_rewriter: 2,
    extractor: 1,
    storyboard_breaker: 2,
    prompt_generator: 1,
  })) {
    assert.equal(
      director.modules[agent].skills.filter((s: any) => s.id.startsWith('heritage-director/')).length,
      count,
    )
    assert.ok(director.modules[agent].prompt)
  }
  const plain = await read(await call('creative-profiles', 'POST', { name: '默认副本' }))
  assert.ok(!JSON.stringify(plain.modules).includes('heritage-director/'))
  await read(await call('creative-profiles/project/1/selection', 'PUT', { profile_id: director.id }))
  const { getDramaCreativeProfile } = await import('../src/services/creative-profiles.js')
  assert.equal(getDramaCreativeProfile(1)?.id, director.id)
  assert.equal((await call('episodes/99/music-cues')).status, 404)
  const progress = 'episodes/1/director-progress'
  assert.equal((await read(await call(progress))).completed, 0)
  assert.equal((await call(progress, 'PUT', { previous: 0, completed: 2 })).status, 400)
  assert.equal((await read(await call(progress, 'PUT', { previous: 0, completed: 1 }))).completed, 1)
  assert.equal((await call(progress, 'PUT', { previous: 0, completed: 1 })).status, 409)
  assert.equal((await read(await call(progress, 'PUT', { previous: 1, completed: 0 }))).completed, 0)
  const uri = 'episodes/1/music-cues'
  const plan = {
    enabled: true,
    bpm: 120,
    downbeat: 0.2,
    beatsPerBar: 4,
    fps: 25,
    segments: [
      { name: 'A', net: 2.2, sourceIn: 0.4 },
      { name: 'B', net: 3, sourceIn: 0.2 },
    ],
    cues: [
      { name: '鼓', at: 2.24, mode: 'bar' },
      { name: '蹄尖', at: 2.25, mode: 'exact' },
      { name: '收声', at: 5.1, mode: 'silence', hold: 1 },
    ],
  }
  assert.equal((await read(await call(uri))).sheet, null)
  const saved = await read(await call(uri, 'PUT', { revision: 0, plan }))
  assert.deepEqual(
    saved.sheet.cues.map((q: any) => [q.frame, q.segment, q.localFrame, q.sourceFrame, q.holdFrames]),
    [
      [55, 'B', 0, 5, 0],
      [56, 'B', 1, 6, 0],
      [127, 'B', 72, 77, 3],
    ],
  )
  assert.equal(saved.sheet.cues[0].bar, 2)
  assert.deepEqual((await read(await call(uri))).sheet, saved.sheet)
  assert.equal((await call(uri, 'PUT', { revision: 0, plan })).status, 409)
  assert.equal((await call(uri, 'PUT', { revision: 1, plan: { ...plan, downbeat: 9 } })).status, 400)
  assert.equal(
    (
      await call(uri, 'PUT', {
        revision: 1,
        plan: { ...plan, cues: [{ name: '越界', at: 5.2, mode: 'exact' }] },
      })
    ).status,
    400,
  )
  assert.equal(
    (await read(await call(uri, 'PUT', { revision: 1, plan: { ...plan, enabled: false } }))).sheet,
    null,
  )
  sqlite.exec("UPDATE style_presets SET is_active=0 WHERE value='heritage-paper-shadow'")
  initDb()
  assert.equal(
    (
      sqlite
        .prepare(
          "SELECT count(*) AS n FROM style_presets WHERE value='heritage-paper-shadow' AND is_active=0",
        )
        .get() as any
    ).n,
    1,
  )
})
