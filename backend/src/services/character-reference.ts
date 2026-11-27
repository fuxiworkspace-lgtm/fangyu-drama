/** 人物卡独立于生成结果保存；兼容旧版本上传的人物图。空数组表示用户明确取消参考。 */
export function characterReferenceImages(character: { referenceImages?: string | null; localPath?: string | null; imageUrl?: string | null }): string[] {
  if (character.referenceImages != null && character.referenceImages !== '') {
    let parsed: unknown
    try { parsed = JSON.parse(character.referenceImages) } catch { throw new Error('人物参考图数据格式无效，请重新上传人物卡') }
    if (!Array.isArray(parsed) || parsed.some(v => typeof v !== 'string')) throw new Error('人物参考图数据格式无效，请重新上传人物卡')
    return [...new Set(parsed.map(v => v.trim()).filter(Boolean))]
  }
  const legacy = [character.localPath, character.imageUrl].find(v => /^\/?static\/uploads\//.test(v || ''))
  return legacy ? [legacy] : []
}
