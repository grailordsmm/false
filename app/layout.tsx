import type { Metadata } from 'next'
import './globals.css'
import './fal-theme.css'

export const metadata: Metadata = {
  applicationName: 'false.ai',
  title: { default: 'false.ai', template: '%s | false.ai' },
  description: 'Browse models and generate media in false.ai, a local generation workspace.',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {

  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  )
}
