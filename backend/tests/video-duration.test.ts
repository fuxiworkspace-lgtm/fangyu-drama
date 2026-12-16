import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateVideoDuration } from '../src/services/video-duration.js'

test('known 15-second services reject incompatible durations instead of shortening them', () => {
  for (const provider of ['volcengine', 'minimax']) {
    assert.doesNotThrow(() => validateVideoDuration(provider, 'https://example.com', 15))
    assert.throws(() => validateVideoDuration(provider, 'https://example.com', 30), /4 至 15/)
    assert.throws(() => validateVideoDuration(provider, 'https://example.com', 3), /4 至 15/)
  }
})
test('30-second and unknown gateways preserve requested durations while rejecting invalid values', () => {
  assert.doesNotThrow(() => validateVideoDuration('aliyun', 'https://example.com', 30))
  assert.doesNotThrow(() => validateVideoDuration('video_inputs', 'https://example.com', 30))
  assert.throws(() => validateVideoDuration('aliyun', 'https://example.com', 31), /2 至 30/)
  assert.throws(() => validateVideoDuration('aliyun', 'https://example.com', 8.5), /整数/)
})
