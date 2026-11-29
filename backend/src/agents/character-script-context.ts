/** 只提供人物出场附近的剧本，避免将整集重复塞给每个角色。 */
export function characterScriptExcerpt(script: string, name: string, limit = 3000): string {
  if (!script || !name) return ''
  const lines = script.split(/\r?\n/)
  const chosen = new Set<number>()
  let sceneHeading = -1
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*#{1,3}\s/.test(lines[i])) sceneHeading = i
    if (!lines[i].includes(name)) continue
    if (sceneHeading >= 0) chosen.add(sceneHeading)
    for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 2); j++) chosen.add(j)
  }
  let output = ''
  let previous = -2
  for (const index of [...chosen].sort((a, b) => a - b)) {
    const piece = `${index > previous + 1 && output ? '\n…\n' : '\n'}${lines[index]}`
    if (output.length + piece.length > limit) {
      output += piece.slice(0, Math.max(0, limit - output.length))
      break
    }
    output += piece
    previous = index
  }
  return output.trim()
}
