import { StudioIcon } from './studio-icons'

export async function readApi<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', signal })
  const data = await response.json()
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'The request failed.')
  return data
}

export function ModelIcon({ category, size = 19 }: { category: string; size?: number }) {
  if (category.includes('video')) return <StudioIcon name="video" size={size} />
  if (category.includes('audio') || category.includes('speech')) return <StudioIcon name="waveform" size={size} />
  if (category.includes('3d')) return <StudioIcon name="box" size={size} />
  if (category.includes('image')) return <StudioIcon name="image" size={size} />
  return <StudioIcon name="models" size={size} />
}
