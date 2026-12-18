'use client'

import { useState } from 'react'

import { Icon } from '@/components/ui'

/** The receipt picker in the page's language (the browser's own says «Choose File»). */
export function ReceiptInput({ choose, chosen }: { choose: string; chosen: string }) {
  const [name, setName] = useState('')
  return (
    <span className="bank-pick">
      <input
        type="file"
        name="receipt"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
        required
        onChange={(event) => setName(event.target.files?.[0]?.name ?? '')}
      />
      <span className="bank-pick-btn" aria-hidden="true">
        <Icon name="camera" size={16} />
        {choose}
      </span>
      <small className="bank-pick-name" dir="auto">
        {name === '' ? '' : `${chosen}: ${name}`}
      </small>
    </span>
  )
}
