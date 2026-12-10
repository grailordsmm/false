import type { Schema } from './fal-catalog'
import { providers } from './provider-keys'

export const videoGateways = ['openrouter', 'vercel'] as const
export type VideoGateway = typeof videoGateways[number]

export const gatewayLabels = providers

export function addGatewayKey(gateway: VideoGateway) {
  return `Add ${gateway === 'openrouter' ? 'an' : 'a'} ${gatewayLabels[gateway]} API key`
}

export type GatewayMedia = { kind: 'image' | 'audio' | 'video'; formats?: string[]; uploadBytes?: number }
export type GatewayOption = {
  gateway: VideoGateway
  model: string
  configured: boolean
  inputs: Schema
  media: Record<string, GatewayMedia>
}

export type GatewayStatus = {
  status: 'Queued' | 'Generating' | 'Completed' | 'Failed'
  note?: string
  data?: { videos: { url: string; content_type: string }[] }
}

export const maxVideoRequestBytes = 64 * 1024 * 1024
