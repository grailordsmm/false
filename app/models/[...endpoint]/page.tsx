import { notFound, redirect } from 'next/navigation'
import { Studio } from '@/components/studio/studio'
import { isAllowedFalEndpoint } from '@/lib/fal-catalog'
import { getFalApiKey } from '@/lib/provider-key-store'

export const dynamic = 'force-dynamic'

export default async function ModelPlayground({ params }: { params: Promise<{ endpoint: string[] }> }) {
  const { endpoint } = await params
  const id = endpoint.join('/')
  if (!isAllowedFalEndpoint(id)) notFound()
  const key = await getFalApiKey()
  if (!key) redirect('/models/create')
  return <Studio initialEndpoint={id} configured />
}
