import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('profiles remain independent and project selection reaches all four agents', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fangyu-profiles-'))
  process.env.SQLITE_PATH = path.join(tmp, 'test.sqlite')
  process.env.WORKSPACE_PATH = path.join(tmp, 'workspace')
  const skillDir = path.join(process.env.WORKSPACE_PATH, 'skills', 'script-rewriter')
  fs.mkdirSync(skillDir, { recursive: true })
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: script-rewriter\ndescription: Test\n---\n\nDefault skill')
  const { Hono } = await import('hono')
  const { default: routes } = await import('../src/routes/creative-profiles.js')
  const { sqlite } = await import('../src/db/index.js')
  const { buildAgentRequestContext } = await import('../src/agents/context.js')
  const { agentRegistry, validAgentTypes } = await import('../src/agents/index.js')
  const app = new Hono().route('/api/v1/creative-profiles', routes)
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(`/api/v1/creative-profiles${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const raw = await res.text()
    assert.equal(res.status, 200, `${method} ${url}: ${raw}`)
    const json = JSON.parse(raw) as any
    return json.data
  }
  sqlite.prepare("INSERT INTO dramas (title, created_at, updated_at) VALUES ('test', 'now', 'now')").run()
  sqlite.prepare("INSERT INTO dramas (title, created_at, updated_at) VALUES ('other', 'now', 'now')").run()
  const first = await call('POST', '', { name: 'A' })
  const second = await call('POST', '', { name: 'B', source_id: first.id })
  assert.equal(first.modules.script_rewriter.skills[0].name, 'script-rewriter')
  for (const type of validAgentTypes) first.modules[type].prompt = `PROFILE_A_${type}`
  first.modules.script_rewriter.skills[0].content = 'PROFILE_A_SKILL'
  await call('PUT', `/${first.id}`, { modules: first.modules, guide: { narrative: '保持细腻的生活对白', camera: '缓慢推镜' } })
  await call('PUT', '/project/1/selection', { profile_id: first.id })
  const rc = buildAgentRequestContext({ dramaId: 1, episodeId: 1 })
  assert.equal(await agentRegistry.script_rewriter.getWorkspace({ requestContext: rc }), undefined)
  for (const type of validAgentTypes) {
    const instructions = await agentRegistry[type].getInstructions({ requestContext: rc })
    assert.match(String(instructions), new RegExp(`PROFILE_A_${type}`))
    assert.match(String(instructions), /保持细腻的生活对白/)
    if (type === 'script_rewriter') assert.match(String(instructions), /PROFILE_A_SKILL/)
  }
  assert.equal(buildAgentRequestContext({ dramaId: 2, episodeId: 2 }).get('creativeProfile'), undefined)
  assert.notEqual((await call('GET', `/${second.id}`)).modules.script_rewriter.prompt, first.modules.script_rewriter.prompt)
  assert.deepEqual((await call('GET', `/${second.id}`)).guide, {})
  const copied = await call('POST', '', { name: 'C', source_id: first.id })
  assert.equal(copied.guide.camera, '缓慢推镜')
  await call('PUT', '/project/1/selection', { profile_id: null })
  assert.equal(buildAgentRequestContext({ dramaId: 1, episodeId: 1 }).get('creativeProfile'), undefined)
  await call('PUT', '/default/guide', { genre: '默认角色的悬疑题材' })
  const defaultContext = buildAgentRequestContext({ dramaId: 1, episodeId: 1 })
  for (const type of validAgentTypes) assert.match(String(await agentRegistry[type].getInstructions({ requestContext: defaultContext })), /默认角色的悬疑题材/)
  const fromDefault = await call('POST', '', { name: 'D' })
  assert.equal(fromDefault.guide.genre, '默认角色的悬疑题材')
})
