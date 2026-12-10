import { localRequest } from '@/lib/provider-key-store'
import { getGatewayOptions } from '@/lib/video-gateway-catalog'

export async function GET(request: Request) {
  if (!localRequest(request)) return Response.json({ error: 'Open the local app to use its video gateways.' }, { status: 403 })
  const endpoint = new URL(request.url).searchParams.get('endpoint') ?? ''
  return Response.json({ options: await getGatewayOptions(endpoint) }, { headers: { 'Cache-Control': 'no-store' } })
}
