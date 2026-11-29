import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('character prompt tool supplies episode evidence and preserves confirmed appearance', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'character-prompt-context-'))
  process.env.SQLITE_PATH = path.join(dir, 'test.sqlite')
  process.env.MYSQL_AUTO_IMPORT = 'false'
  const { sqlite } = await import('../src/db/index.ts')
  const { imagePromptTools } = await import('../src/agents/tools/image-prompt-tools.ts')
  const { RequestContext } = await import('@mastra/core/request-context')
  sqlite.prepare("INSERT INTO episodes (id, drama_id, episode_number, title, script_content, created_at, updated_at) VALUES (1, 1, 1, '测试', '## 仓库\n老周围着围裙清点货物。', 'now', 'now')").run()
  sqlite.prepare("INSERT INTO characters (id, drama_id, name, appearance, styling, locked_image_url, locked_appearance, locked_styling, created_at, updated_at) VALUES (1,1,'老周','新样貌','新衣服','static/test.png','旧样貌','围裙','now','now')").run()
  const rc = new RequestContext<any>()
  rc.set('dramaId', 1); rc.set('episodeId', 1)
  const result = await imagePromptTools.readCharacters.execute!({} as any, { requestContext: rc } as any) as any
  assert.match(result.characters[0].episode_script_excerpt, /老周围着围裙/)
  assert.equal(result.characters[0].locked_styling, '围裙')
  assert.equal(result.characters[0].appearance_locked, true)
  sqlite.close()
  fs.rmSync(dir, { recursive: true, force: true })
})
