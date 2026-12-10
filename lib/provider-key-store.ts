import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { appDataDirectory } from './app-data.ts'
import { providers, type ProviderKey } from './provider-keys.ts'

type KeyInput = Omit<ProviderKey, 'id'> & {
  secret: string
  // Keep respecting restrictions from older records and callers.
  access?: 'inference' | 'unspecified' | 'management' | 'readonly'
  expires?: string
}
type StoredKey = KeyInput & { id: string; addedAt: string }

function keyDirectory() {
  return process.env.FALSE_KEY_DIR || process.env.FAL_STUDIO_KEY_DIR || appDataDirectory('api-keys')
}

export function localRequest(request: Request, requireOrigin = false) {
  const host = request.headers.get('host')
  if (!host || !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) return false
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin' && site !== 'none') return false
  const origin = request.headers.get('origin')
  return origin ? origin === `http://${host}` || origin === `https://${host}` : !requireOrigin
}

const keyId = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i

async function readKeys() {
  const directory = keyDirectory()
  let filenames: string[]
  try {
    filenames = await readdir(/* turbopackIgnore: true */ directory)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const entries = await Promise.all(filenames.filter((name) => name.endsWith('.json') && keyId.test(name.slice(0, -5))).map(async (name) => {
    try {
      return JSON.parse(await readFile(join(directory, name), 'utf8')) as StoredKey
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }))
  return entries.filter((entry): entry is StoredKey => entry !== null).sort((a, b) => b.addedAt.localeCompare(a.addedAt) || b.id.localeCompare(a.id))
}

function publicKey(entry: StoredKey): ProviderKey {
  const { id, name, provider, gateway } = entry
  return { id, name, provider, gateway }
}

export async function listProviderKeys() {
  return (await readKeys()).map(publicKey)
}

export async function getInferenceKey(provider: string, id?: string) {
  const entries = await readKeys().catch(() => [])
  const today = new Date().toISOString().slice(0, 10)
  const key = entries.find((entry) => entry.provider === provider && (!id || entry.id === id) &&
    (entry.access === undefined || entry.access === 'inference' || entry.access === 'unspecified') && (!entry.expires || entry.expires >= today))
  return key && { id: key.id, secret: key.secret }
}

export async function getFalApiKey() {
  return (await getInferenceKey('fal'))?.secret || process.env.FAL_KEY?.trim()
}

export function parseProviderKey(body: unknown): KeyInput | string {
  if (!body || typeof body !== 'object') return 'Enter your API key details.'
  const input = body as Partial<KeyInput>
  const secret = typeof input.secret === 'string' ? input.secret.trim() : ''
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const { provider, access, expires } = input
  const gateway = provider === 'other' && typeof input.gateway === 'string' ? input.gateway.trim() : ''

  if (!/^[\x21-\x7e]{1,2048}$/.test(secret)) return 'Enter a valid API key without spaces.'
  if (name.length > 100) return 'Use up to 100 characters for the name.'
  if (typeof provider !== 'string' || !Object.hasOwn(providers, provider)) return 'Select an AI gateway.'
  if (provider === 'other' && (!gateway || gateway.length > 80)) return 'Enter the gateway name.'
  if (access !== undefined && !['inference', 'unspecified', 'management', 'readonly'].includes(access)) return 'Select an access type.'
  if (expires !== undefined && expires !== '' && (typeof expires !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(expires) || !Number.isFinite(Date.parse(expires)) || new Date(expires).toISOString().slice(0, 10) !== expires)) return 'Enter a valid expiration date.'

  return { secret, name: name || undefined, provider, gateway, access, expires }
}

export async function storeProviderKey(input: KeyInput) {
  const entry = { ...input, id: randomUUID(), addedAt: new Date().toISOString() }
  const directory = keyDirectory()
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temporary = join(directory, `${entry.id}.tmp`)
  try {
    await writeFile(temporary, JSON.stringify(entry), { mode: 0o600, flag: 'wx' })
    await rename(temporary, join(directory, `${entry.id}.json`))
  } finally {
    await rm(temporary, { force: true })
  }
  return publicKey(entry)
}

export async function removeProviderKey(id: string) {
  if (!keyId.test(id)) return false
  await rm(join(keyDirectory(), `${id}.json`), { force: true })
  return true
}
