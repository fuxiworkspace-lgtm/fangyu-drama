export function characterReferencePaths(c: any): string[] {
  const raw = c?.reference_images ?? c?.referenceImages
  if (raw) {
    try { const refs = Array.isArray(raw) ? raw : JSON.parse(raw); return Array.isArray(refs) ? refs.filter((p: unknown) => typeof p === 'string' && p.length) : [] } catch { return [] }
  }
  const image = c?.image_url || c?.imageUrl || ''
  return /^\/?static\/uploads\//.test(image) ? [image] : []
}

export function characterVideoImage(c: any): string {
  return c?.locked_image_url || c?.lockedImageUrl || c?.image_url || c?.imageUrl || ''
}
