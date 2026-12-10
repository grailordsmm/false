import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export function appDataDirectory(name: 'api-keys' | 'video-runs' | 'asset-deletions' | 'asset-storage') {
  const base = process.env.LOCALAPPDATA || homedir()
  const current = join(base, '.false', name)
  const legacy = join(base, '.fal-local-studio', name)
  return !existsSync(/* turbopackIgnore: true */ current) && existsSync(/* turbopackIgnore: true */ legacy) ? legacy : current
}
