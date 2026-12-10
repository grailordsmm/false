'use client'

import { useEffect, useState } from 'react'
import type { FalPrice, FalPricing } from '@/lib/fal-pricing'
import { readApi } from './catalog'

function pricingText(note: string) {
  return note.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((text, index) => {
    if (index % 2 === 0) return text
    return text.startsWith('**') ? <strong key={index}>{text.slice(2, -2)}</strong> : <code key={index}>{text.slice(1, -1)}</code>
  })
}

function unitPrice({ amount, currency, unit }: FalPrice) {
  const price = new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 8 }).format(amount)
  const billingUnit = unit.replace(/^(seconds|minutes|images|videos|generations|requests|megapixels|credits|units)$/i, (word) => word.slice(0, -1))
  return <><strong>{price}</strong> per {billingUnit}.</>
}

export function ModelPricing({ endpoint }: { endpoint: string }) {
  const [pricing, setPricing] = useState<FalPricing | null>()
  useEffect(() => {
    const controller = new AbortController()
    void readApi<{ pricing: FalPricing | null }>('/api/models/pricing?id=' + encodeURIComponent(endpoint), controller.signal)
      .then((result) => { if (!controller.signal.aborted) setPricing(result.pricing) })
      .catch(() => { if (!controller.signal.aborted) setPricing(null) })
    return () => controller.abort()
  }, [endpoint])

  return <div className="fc-billing-note" aria-live="polite">
    {pricing === undefined ? <p>Loading model pricing…</p> : pricing === null
      ? <p>Pricing details are unavailable.</p>
      : <div className="fc-billing-note-copy" tabIndex={0}>{'note' in pricing ? pricingText(pricing.note) : unitPrice(pricing.rate)}</div>}
  </div>
}
