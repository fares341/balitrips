'use client'

/**
 * Paymob Pixel: the card form and the Apple Pay button, inside our page.
 * The SDK is one self-contained file (styles inlined, Shadow DOM) that
 * registers `window.Pixel`. It handles 3-D Secure itself: the bank's page
 * opens, then the customer lands on our return URL like any Paymob payment.
 * If the SDK does not load, the customer is offered Paymob's own page.
 */

import { useEffect, useRef, useState } from 'react'

declare global {
  interface Window {
    Pixel?: new (options: Record<string, unknown>) => unknown
  }
}

/** Pinned: a new SDK release reaches customers only through a code change. */
const SDK_URL = 'https://cdn.jsdelivr.net/npm/paymob-pixel@1.2.10/main.js'
const ELEMENT_ID = 'bt-paymob-pixel'
const GIVE_UP_MS = 15_000

export interface PixelTexts {
  loading: string
  failed: string
  failedCta: string
  /** Arabic labels inside the form; null keeps the SDK's English. */
  form: Record<string, unknown> | null
}

function loadSdk(): Promise<void> {
  if (window.Pixel) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SDK_URL}"]`)
    const script = existing ?? document.createElement('script')
    const ready = () => {
      // A module runs after `load` fires on some engines: wait for the class.
      const started = Date.now()
      const tick = () => {
        if (window.Pixel) resolve()
        else if (Date.now() - started > 5_000) reject(new Error('Pixel did not register'))
        else window.setTimeout(tick, 50)
      }
      tick()
    }
    script.addEventListener('load', ready, { once: true })
    script.addEventListener('error', () => reject(new Error('Pixel failed to load')), {
      once: true,
    })
    if (!existing) {
      script.src = SDK_URL
      script.type = 'module'
      script.crossOrigin = 'anonymous'
      document.head.appendChild(script)
    } else if (window.Pixel) ready()
  })
}

export function PixelForm({
  publicKey,
  clientSecret,
  rtl,
  fallbackUrl,
  texts,
}: {
  publicKey: string
  clientSecret: string
  rtl: boolean
  fallbackUrl: string
  texts: PixelTexts
}) {
  const started = useRef(false)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    if (started.current) return
    started.current = true
    let done = false
    const timer = window.setTimeout(() => {
      if (!done) setState('failed')
    }, GIVE_UP_MS)
    loadSdk()
      .then(() => {
        if (!window.Pixel) throw new Error('Pixel missing')
        new window.Pixel({
          publicKey,
          clientSecret,
          paymentMethods: ['card', 'apple-pay'],
          elementId: ELEMENT_ID,
          showSaveCard: false,
          customStyle: {
            Direction: rtl ? 'rtl' : 'ltr',
            Color_Primary: '#ff9000',
            Color_Border_Payment_Button: '#ff9000',
            Text_Color_For_Payment_Button: '#13301a',
            Color_Error: '#b3261e',
            Radius_Border: '12',
            Font_Weight_Payment_Button: 700,
            Width_of_Container: '100%',
            ...(texts.form ?? {}),
          },
        })
        done = true
        setState('ready')
      })
      .catch((error: unknown) => {
        console.error('[pixel]', error)
        done = true
        setState('failed')
      })
      .finally(() => window.clearTimeout(timer))
    return () => window.clearTimeout(timer)
  }, [publicKey, clientSecret, rtl, texts.form])

  return (
    <div className="pay-pixel">
      {state === 'loading' && (
        <p className="muted pay-pixel-loading" role="status">
          {texts.loading}
        </p>
      )}
      {state === 'failed' && (
        <div className="alert alert-err" role="alert">
          <span>{texts.failed}</span>{' '}
          <a className="btn btn-primary" href={fallbackUrl}>
            {texts.failedCta}
          </a>
        </div>
      )}
      <div id={ELEMENT_ID} hidden={state === 'failed'} />
    </div>
  )
}
