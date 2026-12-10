export type FalPrice = { amount: number; currency: string; unit: string }
export type FalPricing = { note: string } | { rate: FalPrice }

export function falRate(amount: unknown, currency: unknown, unit: unknown): FalPrice | undefined {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 ||
      typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) ||
      typeof unit !== 'string' || !unit.trim() || unit.length > 100) return
  return { amount, currency, unit: unit.trim() }
}

// fal's public playground includes its pricing metadata in JSON-encoded Flight chunks.
// Decode the data without evaluating scripts or rendering markup from the page.
export function readPublicFalPricing(html: string, endpoint: string): FalPricing | null | undefined {
  const data = decodeFalPage(html)
  const model = falPageObject(readFalPageHeader(data, endpoint)?.model)
  if (!model) return
  if (model.hidePricing || model.deprecated || model.removed) return null
  const note = model.pricingInfoOverride
  if (typeof note === 'string' && note.trim() && !/^\$(?:[a-f0-9]+|undefined)$/i.test(note) && note.length <= 15_000) {
    return { note: note.trim().replace(/^\$\$/, '$') }
  }

  for (const match of data.matchAll(/"publicEndpointBilling":(?=\{)/g)) {
    const billing = readFalPageObject(data, match.index + match[0].length)
    if (billing?.endpoint !== endpoint) continue
    const rate = falRate(billing.price, billing.currency ?? 'USD', billing.billing_unit)
    if (rate) return { rate }
  }
}
import { decodeFalPage, falPageObject, readFalPageHeader, readFalPageObject } from './fal-public-page'
