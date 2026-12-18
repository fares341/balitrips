'use client'

import { useState } from 'react'

import { Icon } from '@/components/ui'

/** A bank detail with a copy button (the IBAN without its spaces). */
export function CopyValue({
  label,
  value,
  copyText,
  copyLabel,
  copiedLabel,
  mono = false,
}: {
  label: string
  value: string
  copyText?: string
  copyLabel: string
  copiedLabel: string
  mono?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copyText ?? value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard refused (permissions, old browser): the value stays selectable.
    }
  }
  return (
    <div className="bank-row">
      <span className="muted">{label}</span>
      <b className={mono ? 'bank-mono' : undefined} dir={mono ? 'ltr' : 'auto'}>
        {value}
      </b>
      <button type="button" className="bank-copy" onClick={copy} aria-live="polite">
        <Icon name={copied ? 'check' : 'doc'} size={15} />
        {copied ? copiedLabel : copyLabel}
      </button>
    </div>
  )
}
