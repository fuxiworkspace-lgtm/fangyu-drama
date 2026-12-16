import { test } from 'node:test'
import assert from 'node:assert/strict'
import { continuityPlan, continuityNeedsPrevious } from '../app/utils/storyboard-continuity.js'

test('导演规划仅对需要衔接的镜头建立上一镜依赖', () => {
  const independent = continuityPlan('【衔接规划】独立生成；理由：三年后\n【镜头1】开场')
  const reference = continuityPlan('【衔接规划】参考上一镜；理由：动作继续\n【镜头1】走入')
  const first = continuityPlan('【衔接规划】精确首帧；理由：指定画面起点')
  assert.equal(independent.mode, 'independent')
  assert.equal(continuityNeedsPrevious(independent.mode), false)
  assert.equal(reference.mode, 'reference')
  assert.equal(first.mode, 'first_frame')
  assert.equal(continuityNeedsPrevious(reference.mode), true)
  assert.equal(continuityNeedsPrevious(first.mode), true)
})

test('老分镜没有规划可独立生成，无法识别的规划不会被误当成独立', () => {
  assert.equal(continuityPlan('【镜头1】人物走入画面').mode, 'unplanned')
  assert.equal(continuityPlan('【衔接规划】待确认；理由：尚不明确').mode, 'invalid')
  assert.equal(continuityPlan('【衔接规划】独立生成/参考上一镜/精确首帧').mode, 'invalid')
})
