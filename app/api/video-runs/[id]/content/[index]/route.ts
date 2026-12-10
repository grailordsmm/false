import { localRequest } from '@/lib/provider-key-store'
import { getVideoContent } from '@/lib/video-runs'
import { forbidden, reply, videoError } from '../../../reply'

export async function GET(request: Request, { params }: { params: Promise<{ id: string; index: string }> }) {
  if (!localRequest(request)) return forbidden()
  const { id, index } = await params
  if (!/^\d{1,3}$/.test(index)) return reply({ error: 'Video output not found.' }, 404)
  try {
    return await getVideoContent(request, id, Number(index))
  } catch (problem) {
    return videoError(problem, 'Could not load the video output.')
  }
}
