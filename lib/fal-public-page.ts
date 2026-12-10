export function decodeFalPage(html: string) {
  const chunks = html.matchAll(/<script[^>]*>self\.__next_f\.push\((\[1,"(?:[^"\\]|\\[\s\S])*"\])\)<\/script>/g)
  return Array.from(chunks, (chunk) => JSON.parse(chunk[1])[1] as string).join('')
}

export function readFalPageTexts(data: string) {
  const bytes = Buffer.from(data)
  const texts = new Map<string, string>()
  let offset = 0

  while (offset < bytes.length) {
    const newline = bytes.indexOf(10, offset)
    const lineEnd = newline < 0 ? bytes.length : newline
    const header = /^([\da-f]+):T([\da-f]+),/.exec(bytes.toString('ascii', offset, Math.min(lineEnd, offset + 32)))
    if (!header) {
      offset = lineEnd + 1
      continue
    }

    // Flight text records use UTF-8 byte lengths and need no newline before the next record.
    const start = offset + header[0].length
    const end = start + Number.parseInt(header[2], 16)
    if (end > bytes.length) break
    texts.set(header[1], bytes.toString('utf8', start, end))
    offset = end
  }

  return texts
}

export function falPageObject(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

export function readFalPageObject(data: string, start: number): Record<string, unknown> | undefined {
  if (data[start] !== '{') return
  const tokens = /"(?:[^"\\]|\\[\s\S])*"|[{}]/g
  tokens.lastIndex = start
  let depth = 0
  for (let token = tokens.exec(data); token; token = tokens.exec(data)) {
    if (token[0] === '{') depth++
    if (token[0] === '}' && --depth === 0) return falPageObject(JSON.parse(data.slice(start, tokens.lastIndex)))
  }
}

export function readFalPageHeader(data: string, endpoint: string) {
  const start = data.indexOf('{"endpointId":' + JSON.stringify(endpoint) + ',"model":{')
  const header = readFalPageObject(data, start)
  if (falPageObject(header?.model)?.id === endpoint) return header
}

export async function fetchFalPublicPage(id: string) {
  const url = 'https://fal.ai/models/' + id.split('/').map(encodeURIComponent).join('/')
  const response = await fetch(url, { redirect: 'error', next: { revalidate: 300 }, signal: AbortSignal.timeout(5_000) })
  if (response.ok) return response.text()
}
