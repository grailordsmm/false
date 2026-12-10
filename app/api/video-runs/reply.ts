import { VideoRunError } from '@/lib/video-runs'

export function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export function forbidden() {
  return reply({ error: 'Open the local app to access video runs.' }, 403)
}

export function videoError(problem: unknown, message: string) {
  if (problem instanceof VideoRunError) return reply({ error: problem.message }, problem.status)
  return reply({ error: message }, 502)
}
