# Isnad — sending bookings to suppliers (Dec 2026)

Every paid booking line goes to the supplier that runs it, and the supplier's
answer comes back to the site without the team in the middle.

## Who gets a booking

Supplier offers (Studio → Suppliers → the supplier → «Activities it runs»):

- An offer on **the whole activity** («all packages») covers every package of it.
- An offer on **one package** covers that package only, and wins over a
  whole-activity offer. So two packages of one activity can go to two companies.

The offer is picked when the order is paid (`src/lib/suppliers/after-payment.ts`).

## How it reaches them (Suppliers → «Booking dispatch»)

Any of these, together. The first answer from any of them counts.

| Channel | What the supplier does | Needs |
|---|---|---|
| WhatsApp + e-mail link | Opens `/partner/b/<token>` (no account), accepts with its reference and pick-up time, or declines with a reason. `/partner/s/<token>` lists all its bookings; «Mark as done» after the service. | A WhatsApp number or e-mail on the supplier. WhatsApp also needs an approved template for `supplier_new_booking` (Studio → WhatsApp), because these messages start the conversation. |
| Google Sheet | Each booking is a row. The supplier sets **Status** to Accepted / Declined / Done (and may fill Their ref, Pick-up time, Note). The site reads it every 2 minutes and writes the status back when the answer came another way. | `GOOGLE_SHEETS_CREDENTIALS` on the server (once), and the sheet shared with that account as Editor. |
| Their system (API) | Their system receives our JSON and answers at once or later by webhook. | A connection in Studio → Integrations, type `rest`, service `bookings`, keys `endpoint` (https) and optionally `api_key`, plus a webhook secret. |

No channel ticked = the team books by hand, as before.

## Timing

- Sent by the worker within 2 minutes of payment (`supplier.dispatch`, every 2 minutes).
- The supplier has «Hours to answer» (default 4), never later than 2 hours before the start.
- Declined or no answer → the **backup supplier** gets it (its own offer's cost),
  else the team gets an alert (`staff_alert_supplier`, e-mail + WhatsApp) and the
  line waits in «Waiting for the supplier».
- Accepted → the line is confirmed and the customer is told (same as staff confirming).
- The day before an accepted booking, from 09:00 Bali time, the supplier gets a reminder.
- A cancelled line tells its supplier (link + sheet).
- The customer's name and phone are shown to the supplier only after it accepts
  (or from the start, per supplier).

Staff keep full control on the order page: change the supplier, «Send to the
supplier again», or confirm by hand.

## Private links

`/partner/b/<line>.<mac>` and `/partner/s/<supplier>.<mac>`: HMAC-SHA256 of the
id with the supplier and its `portal_version` (secret `PARTNER_LINK_SECRET`, else
`BETTER_AUTH_SECRET`). A line handed to another supplier stops opening for the
first one; «Retire all its links» in Studio bumps the version. Pages are
`noindex`, `no-referrer`, and answers are rate-limited per link.

## Google Sheets setup (technical team, once)

1. Google Cloud console → a project → enable **Google Sheets API**.
2. IAM → Service accounts → create one (no roles needed) → Keys → Add key → JSON.
3. Put the JSON in the server environment as `GOOGLE_SHEETS_CREDENTIALS`
   (the JSON as is, or base64 of it) and restart the app and the worker.
4. Studio now shows the account's e-mail on each supplier: share the supplier's
   sheet with it as **Editor**, paste the sheet link, tick «Google Sheet», save,
   then «Prepare the sheet» (header row + Status dropdown).

## API contract (for a supplier's developers)

We send (`POST <endpoint>`, JSON, signed):

```
X-Bali-Timestamp: 1765350000
X-Bali-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<raw body>" with the shared secret>
Authorization: Bearer <api_key>        (if set)

{
  "event": "booking.created",            // or "booking.cancelled"
  "reference": "BT-2026-0184-3F2A",
  "line_id": "3f2a…",
  "order": "BT-2026-0184",
  "service": "Ayung rafting — Standard",
  "date": "2026-12-18", "time": "08:00",
  "people": { "total": 4, "adults": 3, "children": 1, "infants": 0 },
  "pickup": "Hotel in Seminyak", "car": null, "notes": "Child aged 9",
  "customer": null,                      // name/phone/email after accepting
  "answer_by": "2026-12-17T04:00:00.000Z",
  "url": "https://balitrips.co/partner/b/…"
}
```

They reply `{"status":"confirmed","supplier_ref":"AY-5521"}`, `{"status":"pending"}`
or `{"status":"declined","reason":"fully booked"}`.

Later answers: `POST https://balitrips.co/api/integrations/<connection id>/webhook`,
signed the same way:

```
{"reference":"BT-2026-0184-3F2A","status":"accepted|declined|done",
 "supplier_ref":"AY-5521","pickup_time":"07:00","note":"…"}
```

## Code

`src/lib/suppliers/dispatch/` — channels, tokens, copy (en/id), load, send,
respond (the one place an answer is applied), sheets, api-contract, webhook,
sweep. Partner pages: `src/app/(partner)`. Adapter: `src/lib/integrations/adapters/rest.ts`.
Migration `0066_supplier_dispatch.sql`.
