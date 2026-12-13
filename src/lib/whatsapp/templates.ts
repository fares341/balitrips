/**
 * Approved WhatsApp templates for the inbox picker, from Mazbot's
 * `GET /whatsapp-templates`. Pure: shared by the inbox and the tests.
 */

export interface InboxTemplate {
  /** Mazbot template id (what send-template takes). */
  id: string
  name: string
  language: string
  /** Body text with {{1}}… placeholders, when Mazbot gives it. */
  body: string | null
  /** How many {{n}} values the body needs. */
  params: number
}

function templateBody(item: Record<string, unknown>): string | null {
  for (const key of ['body', 'body_text', 'message', 'text', 'content']) {
    const value = item[key]
    if (typeof value === 'string' && value.trim() !== '') return value.trim().slice(0, 1200)
  }
  const components = Array.isArray(item.components)
    ? item.components
    : typeof item.components === 'string'
      ? (() => {
          try {
            const parsed: unknown = JSON.parse(item.components as string)
            return Array.isArray(parsed) ? parsed : []
          } catch {
            return []
          }
        })()
      : []
  for (const c of components as unknown[]) {
    const comp = c as Record<string, unknown>
    if (String(comp.type ?? '').toUpperCase() === 'BODY' && typeof comp.text === 'string') {
      return comp.text.slice(0, 1200)
    }
  }
  return null
}

/** Pure: Mazbot's GET /whatsapp-templates answer → approved templates. */
export function parseTemplates(body: unknown): InboxTemplate[] {
  const root = (body ?? {}) as Record<string, unknown>
  const data = root.data as unknown
  const list: unknown[] = Array.isArray(data)
    ? data
    : Array.isArray((data as Record<string, unknown> | undefined)?.templates)
      ? ((data as Record<string, unknown>).templates as unknown[])
      : Array.isArray((data as Record<string, unknown> | undefined)?.data)
        ? ((data as Record<string, unknown>).data as unknown[])
        : Array.isArray(root.templates)
          ? (root.templates as unknown[])
          : []
  const out: InboxTemplate[] = []
  for (const raw of list) {
    if (typeof raw !== 'object' || raw === null) continue
    const item = raw as Record<string, unknown>
    const id = item.id ?? item.template_id
    const name = item.name ?? item.template_name
    const status = String(item.status ?? 'APPROVED').toUpperCase()
    if ((typeof id !== 'number' && typeof id !== 'string') || typeof name !== 'string') continue
    if (status !== 'APPROVED') continue
    const text = templateBody(item)
    const params = text ? new Set(text.match(/\{\{\s*\d+\s*\}\}/g) ?? []).size : 0
    out.push({
      id: String(id),
      name: name.slice(0, 120),
      language: String(item.language ?? item.lang ?? '').slice(0, 10),
      body: text,
      params,
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.language.localeCompare(b.language))
}
