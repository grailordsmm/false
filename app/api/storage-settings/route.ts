import { verifyR2Connection } from '@/lib/asset-r2'
import { localRequest } from '@/lib/provider-key-store'
import { parseR2Credentials, readR2Connection, saveR2Credentials } from '@/lib/r2-settings'

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const forbidden = () => reply({ error: 'Storage credentials are managed from this local app.' }, 403)
const connectionError = () => reply({ error: 'Could not list files in the R2 bucket. Check the account ID, bucket name, and bucket-scoped credentials.' }, 422)

export async function GET(request: Request) {
  if (!localRequest(request)) return forbidden()
  try {
    const { settings } = await readR2Connection()
    return reply({ settings })
  } catch {
    return reply({ error: 'Could not read the local Storage settings.' }, 500)
  }
}

export async function POST(request: Request) {
  if (!localRequest(request, true)) return forbidden()
  try {
    const { credentials } = await readR2Connection()
    if (!credentials) return reply({ error: 'Add R2 credentials to test the connection.' }, 400)
    await verifyR2Connection(credentials, AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]))
    return reply({ reachable: true })
  } catch {
    return connectionError()
  }
}

export async function PUT(request: Request) {
  if (!localRequest(request, true)) return forbidden()
  const credentials = parseR2Credentials(await request.json().catch(() => null))
  if (typeof credentials === 'string') return reply({ error: credentials }, 400)
  try {
    const { settings } = await readR2Connection()
    if (settings.targetFixed && (credentials.accountId !== settings.accountId || credentials.bucket !== settings.bucket)) {
      return reply({ error: 'Use credentials for the bucket already set up for Assets.' }, 409)
    }
    try {
      await verifyR2Connection(credentials, AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]))
    } catch {
      return connectionError()
    }
    await saveR2Credentials(credentials)
    return reply({ settings: { accountId: credentials.accountId, bucket: credentials.bucket, configured: true, source: 'settings', targetFixed: true } })
  } catch {
    return reply({ error: 'Could not save the R2 credentials.' }, 500)
  }
}
