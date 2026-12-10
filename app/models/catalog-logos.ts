const labAssets: Record<string, string> = {
  Alibaba: 'alibaba/alibaba-logo-light-kGRs6n8rQUi7aGf7A2UgBOkOlQR7So.png',
  'Black Forest Labs': 'black-forest-labs/black-forest-labs-logo-light-6FKmf16ut35m1haFTRbQSf2hhhhus5.png',
  Bria: 'bria-ai/bria-ai-logo-light-otdxPpzMneA2G1yFIDZpIzE4AeTtgM.png',
  Bytedance: 'bytedance/bytedance-logo-light-k31vBRWWIzAaH0je0y3cg69LEFSzAa.png',
  Decart: 'decart/decart-logo-light-EYC6w7hNowCCl6ysiffZzy86cC3fPj.png',
  ElevenLabs: 'elevenlabs/elevenlabs-logo-light-HFQWa8yfwUxPNFwHgpiF06G5XalKDf.png',
  Google: 'google/google-logo-light-dVCZSbhUZ3Twyd46Lvis7aodI3QByF.png',
  HeyGen: 'heygen/heygen-logo-light-hF9wUHt6lw8Lr2xuc2lS6iUBzc48Nf.png',
  Ideogram: 'ideogram/ideogram-logo-light-wIEfLbdnd5UeHQuz9UoNpsN7OaFo3B.png',
  Kling: 'kling/kling-logo-light-Vbk7BIWqZCV92Q7JImpQ5RJqV4E0dN.png',
  Krea: 'krea/krea-logo-light-QLSoc3oU8nkqpSHkPqXJBI0VE4upOq.png',
  Luma: 'luma-ai/luma-ai-logo-light-6CWRlrrYeuSQuroceUd20IfXZnylJc.png',
  MiniMax: 'minimax/minimax-logo-light-2zMj3d5bGc5vQrNngtNtzE73Mj6cee.png',
  'Mirelo AI': 'mirelo-ai/mirelo-ai-logo-light-h9zXpIOZGmscWxYJ6lmk1mkg944PPo.png',
  OpenAI: 'openai/openai-logo-light-a7EvkMmQBPo85Cswl1UAsBv9g3Gw2i.png',
  PixVerse: 'pixverse/pixverse-logo-light-FT6TwLjqCFkx3ZalviwkS8bjKCBsiM.png',
  Robbyant: 'robbyant/robbyant-logo-light-VveHedu9BL7vF3gzxckWCFjDjNOdOU.png',
  'Topaz Labs': 'topaz-labs/topaz-labs-logo-light-kaKojy22xYQwmdNwbcQPKuX92wQbr2.png',
  VEED: 'veed/veed-logo-light-shn6RptEZ8Xza8Xq4hh91v2OwGsepm.png',
  xAI: 'xai/xai-logo-light-lZMBCMLhRLHzeGpCh0Mw0kCewoL7Fs.png',
}

const brandNames: Record<string, string> = {
  alibaba: 'Alibaba',
  blackforestlabs: 'Black Forest Labs',
  bria: 'Bria',
  bytedance: 'Bytedance',
  decart: 'Decart',
  elevenlabs: 'ElevenLabs',
  google: 'Google',
  heygen: 'HeyGen',
  ideogram: 'Ideogram',
  kling: 'Kling',
  krea: 'Krea',
  luma: 'Luma',
  minimax: 'MiniMax',
  'mirelo-ai': 'Mirelo AI',
  openai: 'OpenAI',
  pixverse: 'PixVerse',
  robbyant: 'Robbyant',
  topaz: 'Topaz Labs',
  veed: 'VEED',
  xai: 'xAI',
}

export function catalogBrand(namespace: string) {
  if (!Object.hasOwn(brandNames, namespace)) return
  const name = brandNames[namespace]
  const asset = name && labAssets[name]
  if (!asset) return
  const original = 'https://ir7z8qsacw4tk54b.public.blob.vercel-storage.com/labs/' + asset
  const filename = asset.split('/').at(-1)?.replace('.png', '.webp')
  const logo = `https://refinery.fal.media/url/${encodeURIComponent(original)}/tr:w-32,q-80/${filename}`
  return { name, logo }
}
