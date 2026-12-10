'use client'

import Link from 'next/link'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import type { Model } from '@/lib/fal-catalog'
import { ModelSearch } from './model-search'
import { StudioIcon } from './studio-icons'

function FalLogo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 624 624" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" clipRule="evenodd" d="M402.365 0C413.17 0.000231771 421.824 8.79229 422.858 19.5596C432.087 115.528 508.461 191.904 604.442 201.124C615.198 202.161 624 210.821 624 221.638V402.362C624 413.179 615.198 421.839 604.442 422.876C508.461 432.096 432.087 508.472 422.858 604.44C421.824 615.208 413.17 624 402.365 624H221.635C210.83 624 202.176 615.208 201.142 604.44C191.913 508.472 115.538 432.096 19.5576 422.876C8.80183 421.839 0 413.179 0 402.362V221.638C0 210.821 8.80183 202.161 19.5576 201.124C115.538 191.904 191.913 115.528 201.142 19.5596C202.176 8.80183 210.83 0 221.635 0H402.365ZM312 124C208.17 124 124 208.17 124 312C124 415.83 208.17 500 312 500C415.83 500 500 415.83 500 312C500 208.17 415.83 124 312 124Z" />
    </svg>
  )
}

const navigation = [
  { href: '/models', label: 'Models', icon: 'models' },
  { href: '/assets', label: 'Assets', icon: 'assets' },
  { href: '/settings', label: 'Settings', icon: 'settings' },
] as const

export function StudioHeader({ modelsActive = false, assetsActive = false, settingsActive = false, modelSearchEnabled = true, onCatalogNavigate, onModelSelect }: {
  modelsActive?: boolean
  assetsActive?: boolean
  settingsActive?: boolean
  modelSearchEnabled?: boolean
  onCatalogNavigate?: () => void
  onModelSelect?: (model: Model) => void
}) {
  const search = <><StudioIcon name="search" /> <span>Search…</span> <kbd>Ctrl K</kbd></>
  const activeLink = modelsActive ? '/models' : assetsActive ? '/assets' : settingsActive ? '/settings' : undefined
  const navLinks = navigation.map(({ href, label, icon }) => (
    <Link key={href} href={href} aria-current={href === activeLink ? 'page' : undefined} onNavigate={href === '/models' ? onCatalogNavigate : undefined}>
      <StudioIcon name={icon} size={14} /> {label}
    </Link>
  ))
  return (
      <header className="fc-site-header">
        <Link href="/models/create" aria-label="false.ai home"><FalLogo /></Link>
        <Link className="fc-primary fc-site-create" href="/models/create">Create</Link>
        <nav aria-label="Main navigation">
          {navLinks}
        </nav>
        <div className="fc-site-actions">
          {modelSearchEnabled && <ModelSearch onSelect={onModelSelect}>{search}</ModelSearch>}
          <Link className="fc-site-action" href="/settings" aria-label="API keys"><StudioIcon name="key" size={14} /><span>API keys</span></Link>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger className="fc-site-action fc-nav-mobile" aria-label="Open navigation"><StudioIcon name="menu" /></DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="fc-site-nav-menu" align="end" sideOffset={4} collisionPadding={8}>
                {navLinks.map((link) => <DropdownMenu.Item key={link.key} asChild>{link}</DropdownMenu.Item>)}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </header>
  )
}
