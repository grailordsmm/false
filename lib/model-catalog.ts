export const modelCapabilities = {
  Image: ['text-to-image', 'image-to-image'],
  Video: ['text-to-video', 'image-to-video', 'video-to-video', 'audio-to-video'],
  Audio: ['text-to-audio', 'text-to-speech', 'audio-to-audio', 'speech-to-speech', 'video-to-audio'],
} as const

export const mediaCategories = Object.values(modelCapabilities).flat()
export type MediaCategory = typeof mediaCategories[number]

export function isMediaCategory(category: string): category is MediaCategory {
  return mediaCategories.some((value) => value === category)
}

export const catalogPageSizes = [12, 24, 48] as const
export const defaultCatalogPageSize = 24

export type CatalogModel = {
  id: string
  name: string
  description: string
  category: string
  thumbnail?: string
  tags: string[]
  isNew: boolean
}

export type ModelCatalogPage = {
  models: CatalogModel[]
  total: number
  page: number
  pages: number
}

export type CatalogFilters = {
  capabilities: Partial<Record<MediaCategory, number>>
}
