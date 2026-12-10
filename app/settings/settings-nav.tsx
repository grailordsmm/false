'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { HardDrive } from 'lucide-react'
import { StudioIcon } from '@/components/studio/studio-icons'

const modules = [
  { href: '/settings', label: 'API Keys', icon: <StudioIcon name="key" /> },
  { href: '/settings/storage', label: 'Storage', icon: <HardDrive size={16} aria-hidden="true" /> },
]

export function SettingsNav() {
  const pathname = usePathname()

  return (
    <nav className="fc-settings-nav" aria-label="Settings navigation">
      {modules.map(({ href, label, icon }) => (
        <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}>
          {icon}{label}
        </Link>
      ))}
    </nav>
  )
}
