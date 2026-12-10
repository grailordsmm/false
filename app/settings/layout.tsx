import type { ReactNode } from 'react'
import { StudioHeader } from '@/components/studio/reference'
import { SettingsNav } from './settings-nav'
import '@/components/studio/studio.css'
import './settings.css'

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="fc-app fc-settings-page">
      <StudioHeader settingsActive />
      <header className="fc-settings-title">
        <h1>Settings</h1>
        <p>Everything for account, storage, and developer configuration.</p>
      </header>
      <div className="fc-settings-layout">
        <SettingsNav />
        <main className="fc-settings-main" id="main-content">{children}</main>
      </div>
    </div>
  )
}
