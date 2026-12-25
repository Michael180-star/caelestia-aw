const EDGE = 2560
const LIGHT = 1_500_000

export async function smallerPhoto(file: Blob): Promise<Blob | null> {
  if (file.type !== 'image/jpeg' || file.size <= LIGHT) return null
  try {
    const full = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, EDGE / Math.max(full.width, full.height))
    const canvas = new OffscreenCanvas(Math.round(full.width * scale), Math.round(full.height * scale))
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(full, 0, 0, canvas.width, canvas.height)
    full.close()
    const small = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
    return small.size < file.size ? small : null
  } catch {
    return null
  }
}

export const photoName = (word: string) => `${word} ${new Date().toLocaleString('sv-SE').replaceAll(':', '-')}.jpg`
