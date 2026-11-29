import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitScript } from '../../frontend/app/utils/split-script.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('episode heading split preserves all text including preface and scene headings', () => {
  const input = '序言\n# 第一集 开始\n## S01 | 室内\n对白\n# 第二集\n内容'
  const episodes = splitScript(input)
  assert.equal(episodes.length, 2)
  assert.equal(episodes.map(ep => ep.content).join(''), input)
  assert.match(episodes[0].content, /S01/)
  assert.equal(splitScript('没有分集标题的剧本')[0].content, '没有分集标题的剧本')
})

test('import creates a project and episodes atomically with configs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fangyu-import-'))
  process.env.SQLITE_PATH = path.join(dir, 'test.sqlite')
  process.env.MYSQL_AUTO_IMPORT = 'false'
  const { Hono } = await import('hono')
  const { sqlite } = await import('../src/db/index.ts')
  const { default: routes } = await import('../src/routes/dramas.ts')
  const app = new Hono().route('/dramas', routes)
  const send = (body: unknown) => app.request('/dramas/import', {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body)})
  const input = {title:'测试', episodes:[{title:'第一集',content:'内容一'}, {title:'第二集',content:'内容二'}]}
  assert.equal((await send(input)).status, 400)
  assert.equal((sqlite.prepare('select count(*) as n from dramas').get() as any).n, 0)
  const ins = sqlite.prepare("insert into ai_service_configs (name,service_type,provider,base_url,model,api_key,is_active,created_at,updated_at) values (?,?,?, 'https://example.test','[]','test',1,'now','now')")
  ins.run('图片','image','openai'); ins.run('视频','video','video_inputs')
  assert.equal((await send(input)).status, 201)
  assert.deepEqual(sqlite.prepare('select title,content,episode_number from episodes order by episode_number').all(), [{title:'第一集',content:'内容一',episode_number:1},{title:'第二集',content:'内容二',episode_number:2}])
  sqlite.close(); fs.rmSync(dir,{recursive:true,force:true})
})
