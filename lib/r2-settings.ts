import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { appDataDirectory } from './app-data'

export type R2Credentials = { accountId: string; bucket: string; accessKeyId: string; secretAccessKey: string }
export type R2Settings = { accountId: string; bucket: string; configured: boolean; source: 'settings' | 'environment' | 'none'; targetFixed: boolean }

const fileName = 'r2.json'
const validAccount = /^[0-9a-f]{32}$/i
const validBucket = /^[a-z\d][a-z\d-]{1,61}[a-z\d]$/
const validKey = /^[\x21-\x7e]{1,256}$/

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

export function parseR2Credentials(input: unknown): R2Credentials | string {
  const values = input && typeof input === 'object' ? input as Partial<R2Credentials> : {}
  const accountId = text(values.accountId).toLowerCase()
  const bucket = text(values.bucket)
  const accessKeyId = text(values.accessKeyId)
  const secretAccessKey = text(values.secretAccessKey)
  if (!validAccount.test(accountId)) return 'Enter a valid Cloudflare Account ID.'
  if (!validBucket.test(bucket)) return 'Enter a valid R2 bucket name.'
  if (!validKey.test(accessKeyId) || !validKey.test(secretAccessKey)) return 'Enter the R2 Access Key ID and Secret Access Key.'
  return { accountId, bucket, accessKeyId, secretAccessKey }
}

async function readSettingsFile() {
  const file = join(/* turbopackIgnore: true */ appDataDirectory('asset-storage'), fileName)
  try {
    const result = parseR2Credentials(JSON.parse(await readFile(file, 'utf8')))
    if (typeof result === 'string') throw new Error('Invalid saved R2 credentials.')
    return result
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export async function readR2Connection(): Promise<{ settings: R2Settings; credentials: R2Credentials | null }> {
  const saved = await readSettingsFile()
  const preset = {
    accountId: text(process.env.FALSE_R2_ACCOUNT_ID).toLowerCase(), bucket: text(process.env.FALSE_R2_BUCKET),
    accessKeyId: text(process.env.FALSE_R2_ACCESS_KEY_ID), secretAccessKey: text(process.env.FALSE_R2_SECRET_ACCESS_KEY),
  }
  const credentials = saved ?? parseR2Credentials(preset)
  const configured = typeof credentials !== 'string'
  const source = saved ? 'settings' : preset.accessKeyId || preset.secretAccessKey ? 'environment' : 'none'
  const { accountId, bucket } = saved ?? preset
  return { credentials: configured ? credentials : null, settings: { accountId, bucket, configured, source, targetFixed: validAccount.test(accountId) && validBucket.test(bucket) } }
}

export async function saveR2Credentials(credentials: R2Credentials) {
  const directory = appDataDirectory('asset-storage')
  const temporary = join(/* turbopackIgnore: true */ directory, `${randomUUID()}.tmp`)
  await mkdir(/* turbopackIgnore: true */ directory, { recursive: true, mode: 0o700 })
  try {
    await writeFile(temporary, JSON.stringify(credentials), { mode: 0o600, flag: 'wx' })
    await rename(temporary, join(/* turbopackIgnore: true */ directory, fileName))
  } finally {
    await rm(temporary, { force: true })
  }
}
