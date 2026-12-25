import { shallowReactive } from 'vue'

export interface LoadedImage {
  image?: HTMLImageElement
  /** loaded without CORS: visible on screen, but must be left out of PNG export */
  tainted: boolean
  failed: boolean
}

const cache = shallowReactive<Record<string, LoadedImage>>({})
const pending = new Map<string, Promise<LoadedImage>>()

function load(src: string, cors: boolean) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    if (cors) img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

export function loadImage(src: string): Promise<LoadedImage> {
  let job = pending.get(src)
  if (!job) {
    job = load(src, true)
      .then((image) => ({ image, tainted: false, failed: false }))
      .catch(() =>
        load(src, false)
          .then((image) => ({ image, tainted: true, failed: false }))
          .catch(() => ({ tainted: false, failed: true })),
      )
      .then((result) => (cache[src] = result))
    pending.set(src, job)
  }
  return job
}

export function getImage(src: string): LoadedImage | undefined {
  if (!cache[src]) void loadImage(src)
  return cache[src]
}
