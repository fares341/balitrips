import { and, eq } from 'drizzle-orm'

import { db } from '@/db'
import { payments } from '@/db/schema'
import { BANK_METHOD, type TransferReceipt } from '@/lib/payments/bank-transfer'
import { contentDisposition, readPrivateObject } from '@/lib/storage'

import { isUuid } from '../../../../_lib/form'
import { requireCapability } from '../../../../_lib/session'

/** A bank-transfer receipt the customer uploaded (owner, 18 Dec 2026), for staff. */
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' }

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireCapability('orders.read')
  const { id } = await params
  const index = Number(new URL(request.url).searchParams.get('i') ?? '0')
  if (!isUuid(id) || !Number.isInteger(index) || index < 0) {
    return new Response(null, { status: 404, headers: NO_STORE })
  }
  const [row] = await db
    .select({ rawPayload: payments.rawPayload })
    .from(payments)
    .where(and(eq(payments.orderId, id), eq(payments.method, BANK_METHOD)))
    .limit(1)
  const receipts = (row?.rawPayload as { receipts?: TransferReceipt[] } | null)?.receipts
  const file = Array.isArray(receipts) ? receipts[index] : undefined
  if (!file) return new Response(null, { status: 404, headers: NO_STORE })
  const bytes = await readPrivateObject(file.key)
  if (bytes === null) return new Response(null, { status: 404, headers: NO_STORE })
  return new Response(Buffer.from(bytes), {
    headers: {
      ...NO_STORE,
      'Content-Type': file.contentType,
      'Content-Disposition': contentDisposition(file.filename).replace(/^attachment/, 'inline'),
    },
  })
}
