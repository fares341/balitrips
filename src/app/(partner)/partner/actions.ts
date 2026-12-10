'use server'

import { redirect } from 'next/navigation'

import { consumeKey } from '@/lib/rate-limit'
import { loadDispatchLine, loadSupplier } from '@/lib/suppliers/dispatch/load'
import { applySupplierAnswer } from '@/lib/suppliers/dispatch/respond'
import { lineTokenValid, tokenId } from '@/lib/suppliers/dispatch/token'

type Kind = 'accepted' | 'declined' | 'done'

const text = (form: FormData, name: string, max: number): string | null => {
  const value = form.get(name)
  if (typeof value !== 'string') return null
  const clean = value.trim().slice(0, max)
  return clean === '' ? null : clean
}

async function answer(token: string, kind: Kind, form: FormData): Promise<never> {
  const back = (m: string) => redirect(`/partner/b/${encodeURIComponent(token)}?m=${m}`)
  const lineId = tokenId(token)
  if (!lineId) back('missing')
  const line = await loadDispatchLine(lineId as string)
  const supplier = line?.supplierId ? await loadSupplier(line.supplierId) : null
  if (!line || !supplier || !lineTokenValid(token, line.id, supplier.id, supplier.portalVersion)) {
    back('missing')
  }
  const result = await applySupplierAnswer({
    lineId: line!.id,
    answer: kind,
    via: 'link',
    supplierId: supplier!.id,
    supplierRef: text(form, 'ref', 128),
    pickupTime: text(form, 'pickup', 5),
    note: text(form, 'note', 500),
  })
  back(result.ok ? kind : 'late')
  throw new Error('unreachable')
}

async function limited(token: string): Promise<boolean> {
  try {
    const verdict = await consumeKey(`partner:${token.slice(0, 32)}`, { window: 600, max: 20 })
    return !verdict.allowed
  } catch {
    return false
  }
}

export async function acceptBooking(token: string, form: FormData): Promise<void> {
  if (await limited(token)) redirect(`/partner/b/${encodeURIComponent(token)}?m=late`)
  await answer(token, 'accepted', form)
}

export async function declineBooking(token: string, form: FormData): Promise<void> {
  if (await limited(token)) redirect(`/partner/b/${encodeURIComponent(token)}?m=late`)
  await answer(token, 'declined', form)
}

export async function markBookingDone(token: string, form: FormData): Promise<void> {
  if (await limited(token)) redirect(`/partner/b/${encodeURIComponent(token)}?m=late`)
  await answer(token, 'done', form)
}
