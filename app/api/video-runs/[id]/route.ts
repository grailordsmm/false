import { localRequest } from '@/lib/provider-key-store'
import { getVideoStatus } from '@/lib/video-runs'
import { forbidden, reply, videoError } from '../reply'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!localRequest(request)) return forbidden()
  try {
    return reply(await getVideoStatus((await params).id))
  } catch (problem) {
    return videoError(problem, 'Could not check this video run.')
  }
}
