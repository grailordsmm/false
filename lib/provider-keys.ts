export const providers = {
  fal: 'fal.ai',
  openrouter: 'OpenRouter',
  vercel: 'Vercel AI Gateway',
  other: 'Other AI gateway',
} as const

export type ProviderKey = {
  id: string
  name?: string
  provider: keyof typeof providers
  gateway: string
}
