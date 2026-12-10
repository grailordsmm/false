import { localRequest } from '@/lib/provider-key-store'
import { videoGateways, type VideoGateway } from '@/lib/video-gateway'
import { readVideoRequest, submitVideo } from '@/lib/video-runs'
import { forbidden, reply, videoError } from './reply'

export async function POST(request: Request) {
  if (!localRequest(request, true)) return forbidden()
  try {
    const data = await readVideoRequest(request) as { endpoint?: unknown; gateway?: unknown; input?: unknown } | null
    if (typeof data?.endpoint !== 'string' || !videoGateways.includes(data.gateway as VideoGateway)) {
      return reply({ error: 'Select a model and video gateway.' }, 400)
    }
    return reply(await submitVideo(data.endpoint, data.gateway as VideoGateway, data.input), 202)
  } catch (problem) {
    return videoError(problem, 'Could not confirm submission. Check your gateway activity before trying again.')
  }
}
