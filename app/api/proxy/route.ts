import { createRouteHandler } from '@fal-ai/server-proxy/nextjs'
import type { NextRequest } from 'next/server'
import { getFalApiKey, localRequest } from '@/lib/provider-key-store'

const proxy = createRouteHandler({
  allowUnauthorizedRequests: false,
  // The local request check below is the app's access check for every proxy method.
  isAuthenticated: async () => true,
  resolveFalAuth: async () => {
    const key = await getFalApiKey()
    return key ? `Key ${key}` : ''
  },
})

function forward(request: NextRequest) {
  if (!localRequest(request, request.method !== 'GET')) return Response.json({ detail: 'Use false.ai on your local machine to run models.' }, { status: 403 })
  return proxy[request.method as keyof typeof proxy](request)
}

export { forward as GET, forward as POST, forward as PUT }
