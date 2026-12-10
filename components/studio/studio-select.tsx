'use client'

import * as Select from '@radix-ui/react-select'
import type { ReactNode } from 'react'
import { StudioIcon } from './studio-icons'

type Option = { value: string; label: string }

export function StudioSelect({ id, label, title, value, options, onChange, placeholder, className, menuClassName, menuAlign, triggerText, disabled, icon }: {
  id?: string
  label?: string
  title?: string
  value: string | undefined
  options: Option[]
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  menuClassName?: string
  menuAlign?: 'start' | 'center' | 'end'
  triggerText?: string
  disabled?: boolean
  icon?: ReactNode
}) {
  return (
    <Select.Root value={value === undefined ? '' : ':' + value} onValueChange={(next) => onChange(next.slice(1))} disabled={disabled}>
      <Select.Trigger id={id} aria-label={label} title={title} className={`fc-select ${className ?? ''}`}>
        <span className="fc-select-label">{icon}<Select.Value placeholder={placeholder}>{triggerText}</Select.Value></span>
        <Select.Icon className="fc-select-chevron"><StudioIcon name="down" /></Select.Icon>
      </Select.Trigger>
      {/* Keep the popup inside any native modal that owns the trigger. */}
      <Select.Content className={`fc-select-menu ${menuClassName ?? ''}`} position="popper" align={menuAlign} sideOffset={4} collisionPadding={8}>
        <Select.Viewport className="fc-select-viewport">
          {options.map((option) => (
            <Select.Item className="fc-select-option" key={option.value} value={':' + option.value} textValue={option.label}>
              <Select.ItemText>{option.label}</Select.ItemText>
              <Select.ItemIndicator className="fc-select-check"><StudioIcon name="check" size={14} /></Select.ItemIndicator>
            </Select.Item>
          ))}
        </Select.Viewport>
      </Select.Content>
    </Select.Root>
  )
}
