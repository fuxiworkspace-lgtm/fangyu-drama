import { test } from 'node:test'
import assert from 'node:assert/strict'
import { characterScriptExcerpt } from '../src/agents/character-script-context.ts'

test('character prompt context includes the relevant scene and nearby costume evidence', () => {
  const script = '# 第一集\n## S01 | 产品室\n陈锐穿白衬衫。\n他站在机器旁。\n\n## S02 | 仓库\n老周围着围裙清点货物。\n小徐进门。'
  const result = characterScriptExcerpt(script, '老周')
  assert.match(result, /S02 \| 仓库/)
  assert.match(result, /围裙/)
  assert.doesNotMatch(result, /白衬衫/)
  assert.equal(characterScriptExcerpt(script, '不存在'), '')
})

test('long script evidence remains bounded', () => {
  const result = characterScriptExcerpt(`## 场景\n角色${'很长的描述'.repeat(1000)}`, '角色', 200)
  assert.ok(result.includes('角色'))
  assert.ok(result.length <= 200)
})
