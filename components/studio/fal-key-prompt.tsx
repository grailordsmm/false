import Link from 'next/link'

export function FalKeyPrompt({ message }: { message?: string }) {
  return (
    <div className="fc-key-required">
      <p>{message ?? 'Add an API key to load models.'}</p>
      <Link className="fc-primary" href="/settings">Add API key</Link>
    </div>
  )
}
