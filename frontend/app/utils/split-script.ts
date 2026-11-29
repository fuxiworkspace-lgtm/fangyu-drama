export function splitScript(text: string): { title: string; content: string }[] {
  const source = text.replace(/\r\n?/g, '\n')
  if (!source.trim()) return []
  const heading = /^[ \t]*(?:#{1,3}[ \t]*)?(?:第[ \t]*[零〇一二三四五六七八九十百千\d]+[ \t]*[集回]|episode[ \t]+\d+)(?:[ \t]*[:：·.\-—]?[ \t]*[^\n]{0,80})?[ \t]*$/gim
  const matches = [...source.matchAll(heading)]
  if (!matches.length) return [{ title: '第1集', content: source }]
  return matches.map((match, i) => ({ title: match[0].trim().replace(/^#{1,3}\s*/, '').slice(0, 100), content: source.slice(i === 0 ? 0 : match.index!, matches[i + 1]?.index ?? source.length) }))
}
