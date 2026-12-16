// 分镜规划写在 description 中，以便草稿、历史版本与现有数据一起保存。
export function continuityPlan(description) {
  const match = String(description || '').match(/【衔接规划】([^\n\r]*)/)
  if (!match) return { mode: 'unplanned', text: '' }
  const text = match[1].trim()
  if (/^独立生成(?:[；;，,：:\s]|$)/.test(text)) return { mode: 'independent', text }
  if (/^参考上一镜(?:[；;，,：:\s]|$)/.test(text)) return { mode: 'reference', text }
  if (/^精确首帧(?:[；;，,：:\s]|$)/.test(text)) return { mode: 'first_frame', text }
  return { mode: 'invalid', text }
}

export function continuityNeedsPrevious(mode) {
  return mode === 'reference' || mode === 'first_frame'
}
