export interface ImageSize {
  width: number
  height: number
}

const SVG_TYPE = "image/svg+xml"

/**
 * The size of an image file in pixels, or null when the browser cannot read
 * it. An SVG gives the size of its `viewBox`, or its `width` and `height`:
 * a browser reports no natural size for an SVG with a `viewBox` only.
 */
export async function readImageSize(file: Blob): Promise<ImageSize | null> {
  if (file.type === SVG_TYPE) return svgSize(await file.text())
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    const finish = (size: ImageSize | null) => {
      URL.revokeObjectURL(url)
      resolve(size)
    }
    image.onload = () =>
      finish(image.naturalWidth > 0 && image.naturalHeight > 0 ? { width: image.naturalWidth, height: image.naturalHeight } : null)
    image.onerror = () => finish(null)
    image.src = url
  })
}

/** The size that the root `<svg>` element of a drawing gives. */
export function svgSize(svg: string): ImageSize | null {
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? ""
  const viewBox = /\bviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(root)
  const width = /\bwidth\s*=\s*["']([\d.]+)(?:px)?["']/i.exec(root)
  const height = /\bheight\s*=\s*["']([\d.]+)(?:px)?["']/i.exec(root)
  const size = viewBox
    ? { width: Number(viewBox[1]), height: Number(viewBox[2]) }
    : width && height
      ? { width: Number(width[1]), height: Number(height[1]) }
      : null
  return size && size.width > 0 && size.height > 0 ? size : null
}
