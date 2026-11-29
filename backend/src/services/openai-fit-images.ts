/** openai.fit 参考图托管：仅向指定服务商上传，严禁写出密钥或响应链接。 */
export function isOpenAiFitUrl(baseUrl: string): boolean {
  try { const url = new URL(baseUrl); return url.protocol === 'https:' && url.hostname.toLowerCase() === 'openai.fit' } catch { return false }
}
export async function prepareOpenAiFitImages(images: string[], apiKey: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  return prepareOpenAiFitMedia(images, apiKey, /^data:image\/(png|jpeg|webp);base64,/i, '参考图', fetchImpl)
}
export async function prepareOpenAiFitAudio(audio: string[], apiKey: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  return prepareOpenAiFitMedia(audio, apiKey, /^data:audio\/(wav|mp3);base64,/i, '参考音频', fetchImpl)
}
async function prepareOpenAiFitMedia(images: string[], apiKey: string, allowed: RegExp, label: string, fetchImpl: typeof fetch): Promise<string[]> {
  const hosted: string[] = []
  for (const image of images) {
    if (/^https:\/\//i.test(image)) { hosted.push(image); continue }
    if (!allowed.test(image)) throw new Error(`${label}格式无效或不是公网 HTTPS 链接`)
    const response = await fetchImpl('https://openai.fit/v1/uploads', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ data_url: image }), signal: AbortSignal.timeout(60_000),
    })
    if (!response.ok) throw new Error(`${label}上传失败（HTTP ${response.status}），请检查密钥或素材格式`)
    const result: any = await response.json()
    if (typeof result.url !== 'string' || !/^https:\/\//i.test(result.url)) throw new Error(`${label}上传未返回有效的 HTTPS 链接`)
    hosted.push(result.url)
  }
  return hosted
}
