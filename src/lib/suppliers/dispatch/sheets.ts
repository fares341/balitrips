import 'server-only'

/**
 * Google Sheet channel (owner, Dec 2026: «شيت جوجل مربوط… يوافق او يرفض
 * ويسمّع عندنا في السايت»).
 *
 * One service account for the whole site: GOOGLE_SHEETS_CREDENTIALS holds its
 * JSON key (the file Google gives, as is or base64). Staff share each
 * supplier's sheet with the account's e-mail (shown in Studio) as an Editor.
 *
 * Each booking is one row; the supplier changes the Status cell (a dropdown:
 * Waiting / Accepted / Declined / Done) and may fill Their ref, Pick-up time
 * and Note. The sweep reads the rows back every few minutes. Signing is done
 * here with node:crypto — no Google SDK.
 */

import { createSign } from 'node:crypto'

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const API = 'https://sheets.googleapis.com/v4/spreadsheets'

/** The columns, in order. Status is a dropdown the supplier changes. */
export const SHEET_HEADER = [
  'Booking',
  'Service',
  'Date',
  'Time',
  'People',
  'Pick-up',
  'Notes',
  'Customer',
  'Customer phone',
  'Answer by',
  'Status',
  'Their ref',
  'Pick-up time',
  'Note',
  'Link',
] as const
export const STATUS_COLUMN = SHEET_HEADER.indexOf('Status')
export const SHEET_STATUSES = ['Waiting', 'Accepted', 'Declined', 'Done', 'Cancelled'] as const
export type SheetStatus = (typeof SHEET_STATUSES)[number]

interface ServiceAccount {
  client_email: string
  private_key: string
}

export function serviceAccount(): ServiceAccount | null {
  const raw = (process.env.GOOGLE_SHEETS_CREDENTIALS ?? '').trim()
  if (raw === '') return null
  try {
    const text = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')
    const parsed = JSON.parse(text) as Partial<ServiceAccount>
    if (typeof parsed.client_email !== 'string' || typeof parsed.private_key !== 'string') {
      return null
    }
    return { client_email: parsed.client_email, private_key: parsed.private_key }
  } catch {
    return null
  }
}

/** The e-mail staff share a sheet with, or null when the site has no account. */
export function sheetsAccountEmail(): string | null {
  return serviceAccount()?.client_email ?? null
}

let cached: { token: string; until: number } | null = null

async function accessToken(): Promise<string> {
  const account = serviceAccount()
  if (!account) throw new Error('GOOGLE_SHEETS_CREDENTIALS is not set')
  if (cached && cached.until > Date.now() + 60_000) return cached.token
  const now = Math.floor(Date.now() / 1000)
  const head = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url')
  const claims = Buffer.from(
    JSON.stringify({
      iss: account.client_email,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    }),
  ).toString('base64url')
  const signer = createSign('RSA-SHA256')
  signer.update(`${head}.${claims}`)
  const signature = signer.sign(account.private_key).toString('base64url')
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${head}.${claims}.${signature}`,
    }),
    signal: AbortSignal.timeout(15_000),
  })
  const body = (await response.json().catch(() => ({}))) as {
    access_token?: string
    expires_in?: number
    error_description?: string
  }
  if (!response.ok || !body.access_token) {
    throw new Error(`Google sign-in failed: ${body.error_description ?? response.status}`)
  }
  cached = { token: body.access_token, until: Date.now() + (body.expires_in ?? 3600) * 1000 }
  return body.access_token
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await accessToken()
  const response = await fetch(`${API}/${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(20_000),
  })
  const body = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } }
  if (!response.ok) {
    const reason = body.error?.message ?? `HTTP ${response.status}`
    throw new Error(
      response.status === 403 || response.status === 404
        ? `The sheet is not shared with ${sheetsAccountEmail() ?? 'the site'} (or the id is wrong): ${reason}`
        : `Google Sheets: ${reason}`,
    )
  }
  return body
}

function range(tab: string, cells: string): string {
  return encodeURIComponent(`'${tab}'!${cells}`)
}

/** Column letter of a 0-based index (A…O). */
export function columnLetter(index: number): string {
  return String.fromCharCode(65 + index)
}

const LAST = columnLetter(SHEET_HEADER.length - 1)

/** Makes the tab, the header row and the Status dropdown when they are missing. */
export async function prepareSheet(sheetId: string, tab: string): Promise<void> {
  const meta = await call<{ sheets?: { properties: { sheetId: number; title: string } }[] }>(
    `${sheetId}?fields=sheets.properties`,
  )
  let tabId = meta.sheets?.find((s) => s.properties.title === tab)?.properties.sheetId
  if (tabId === undefined) {
    const added = await call<{ replies: { addSheet: { properties: { sheetId: number } } }[] }>(
      `${sheetId}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({ requests: [{ addSheet: { properties: { title: tab } } }] }),
      },
    )
    tabId = added.replies[0]?.addSheet.properties.sheetId ?? 0
  }
  const head = await call<{ values?: string[][] }>(`${sheetId}/values/${range(tab, `A1:${LAST}1`)}`)
  if ((head.values?.[0]?.[0] ?? '') === SHEET_HEADER[0]) return
  await call(`${sheetId}/values/${range(tab, `A1:${LAST}1`)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values: [[...SHEET_HEADER]] }),
  })
  await call(`${sheetId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          setDataValidation: {
            range: {
              sheetId: tabId,
              startRowIndex: 1,
              startColumnIndex: STATUS_COLUMN,
              endColumnIndex: STATUS_COLUMN + 1,
            },
            rule: {
              condition: {
                type: 'ONE_OF_LIST',
                values: SHEET_STATUSES.map((value) => ({ userEnteredValue: value })),
              },
              showCustomUi: true,
              strict: false,
            },
          },
        },
        {
          repeatCell: {
            range: { sheetId: tabId, startRowIndex: 0, endRowIndex: 1 },
            cell: { userEnteredFormat: { textFormat: { bold: true } } },
            fields: 'userEnteredFormat.textFormat.bold',
          },
        },
        {
          updateSheetProperties: {
            properties: { sheetId: tabId, gridProperties: { frozenRowCount: 1 } },
            fields: 'gridProperties.frozenRowCount',
          },
        },
      ],
    }),
  })
}

/** Adds one row; returns its row number (1-based). */
export async function appendRow(sheetId: string, tab: string, row: string[]): Promise<number> {
  await prepareSheet(sheetId, tab)
  const result = await call<{ updates?: { updatedRange?: string } }>(
    `${sheetId}/values/${range(tab, `A:${LAST}`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    { method: 'POST', body: JSON.stringify({ values: [row] }) },
  )
  return rowFromRange(result.updates?.updatedRange ?? '') ?? 0
}

/** `'Bookings'!A7:O7` → 7. */
export function rowFromRange(a1: string): number | null {
  const m = /![A-Z]+(\d+)/.exec(a1)
  return m ? Number(m[1]) : null
}

/** Every row under the header, as strings (missing cells = ''). */
export async function readRows(sheetId: string, tab: string): Promise<string[][]> {
  const result = await call<{ values?: string[][] }>(
    `${sheetId}/values/${range(tab, `A2:${LAST}`)}`,
  )
  return (result.values ?? []).map((row) => SHEET_HEADER.map((_, i) => String(row[i] ?? '').trim()))
}

/** Writes Status (and the columns after it) of one row. */
export async function writeStatus(
  sheetId: string,
  tab: string,
  rowNumber: number,
  status: SheetStatus,
): Promise<void> {
  const cell = `${columnLetter(STATUS_COLUMN)}${rowNumber}`
  await call(`${sheetId}/values/${range(tab, cell)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values: [[status]] }),
  })
}

/** What a row's Status cell means for us. Lenient: case, spaces, Indonesian. */
export function readStatus(cell: string): 'accepted' | 'declined' | 'done' | null {
  const text = cell.trim().toLowerCase()
  if (['accepted', 'accept', 'yes', 'ok', 'diterima', 'terima', 'confirmed'].includes(text)) {
    return 'accepted'
  }
  if (
    ['declined', 'decline', 'no', 'ditolak', 'tolak', 'rejected', 'full', 'penuh'].includes(text)
  ) {
    return 'declined'
  }
  if (['done', 'selesai', 'completed', 'finished'].includes(text)) return 'done'
  return null
}
