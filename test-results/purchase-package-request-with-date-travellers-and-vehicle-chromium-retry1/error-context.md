# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: purchase.spec.ts >> package: request with date, travellers and vehicle
- Location: e2e/purchase.spec.ts:195:5

# Error details

```
Error: no calendar

expect(locator).toBeVisible() failed

Locator: locator('aside.bt-booking').locator('.cal').first()
Expected: visible
Timeout: 15000ms
Error: element(s) not found

Call log:
  - no calendar with timeout 15000ms
  - waiting for locator('aside.bt-booking').locator('.cal').first()

```

```yaml
- link "Skip to content":
  - /url: "#main"
- banner:
  - button "English"
  - text: Display currency
  - combobox "Display currency":
    - option "SAR"
    - option "USD"
    - option "EUR"
    - option "GBP" [selected]
    - option "EGP"
    - option "AED"
    - option "KWD"
    - option "QAR"
    - option "BHD"
    - option "OMR"
    - option "JOD"
    - option "IDR"
    - option "TRY"
    - option "MYR"
  - button "Account"
  - link "Notifications (1)":
    - /url: /en/account/notifications
    - text: "1"
  - link "Bali Trips — Home":
    - /url: /en
    - img "Bali Trips"
  - link "Favorites":
    - /url: /en/account/favorites
  - link "My Trip":
    - /url: /en/my-trip
  - link "Start Planning":
    - /url: /en/services
  - navigation "Main":
    - list:
      - listitem:
        - link "Home":
          - /url: /en
      - listitem:
        - link "Services":
          - /url: /en/services
      - listitem:
        - link "Interactive Map":
          - /url: /en/map
      - listitem:
        - link "Activities":
          - /url: /en/activities
      - listitem:
        - link "About":
          - /url: /en/about
      - listitem:
        - link "Articles":
          - /url: /en/blog
- main:
  - text: Ready-made packages
  - heading "Your whole trip in one booking" [level=1]:
    - text: Your whole trip
    - emphasis: in one booking
  - paragraph: Hand-picked activities, a day-by-day plan and a fixed price for your group. Pick a package and we handle the rest.
  - text: Before you choose
  - heading "A package or an itinerary?" [level=2]
  - text: The itinerary
  - paragraph: A detailed day-by-day guide; you book everything yourself.
  - text: The package
  - paragraph: "Booked for you: activities, transport and a daily plan."
  - text: Hand-picked packages
  - heading "Choose the mood of your trip" [level=2]
  - status:
    - heading "Packages are on their way" [level=2]
    - paragraph: We are putting together our first ready-made Bali packages. Meanwhile, pick a day-by-day itinerary, book activities, or ask us to plan the whole trip for you.
    - link "See itineraries":
      - /url: /en/itineraries
    - link "Browse activities":
      - /url: /en/activities
    - link "Plan my trip":
      - /url: /en/custom
  - text: In every package
  - heading "Everything booked before you land" [level=2]
  - list:
    - listitem: Booked activities At confirmed times, no queues.
    - listitem: A daily plan On your phone, whenever you need it.
    - listitem: A fixed group price Covers up to the number of people shown.
  - text: Inspiration
  - heading "Design a trip your way" [level=2]
  - link "Honeymoon Unforgettable romantic moments":
    - /url: /en/custom
  - link "Family Fun for kids, ease for adults":
    - /url: /en/custom
  - link "Adventure Volcano, river and jungle":
    - /url: /en/custom
  - link "Relaxation Calm, nature and spa":
    - /url: /en/custom
  - text: Simple steps
  - heading "How to book your package" [level=2]
  - list:
    - listitem:
      - emphasis: "1"
      - text: Choose a package By the mood of your trip and its length.
    - listitem:
      - emphasis: "2"
      - text: Pick a start date The price is fixed and covers up to the people shown.
    - listitem:
      - emphasis: "3"
      - text: Book and pay One payment for everything, no hidden fees.
    - listitem:
      - emphasis: "4"
      - text: We confirm every service We confirm each service with its provider after you book.
  - link "Not the package you want? Tell us your dates and interests, and we design your whole trip. Design your trip":
    - /url: /en/custom
    - text: Not the package you want?
    - paragraph: Tell us your dates and interests, and we design your whole trip.
    - text: Design your trip
- contentinfo:
  - img "Bali Trips"
  - paragraph: A Saudi platform dedicated to Bali, designed for travelers from around the world — discover the island, plan your trip and book activities in one place.
  - group "Social media & contact":
    - link "Instagram":
      - /url: https://www.instagram.com/balitrips.sa
    - link "TikTok":
      - /url: https://www.tiktok.com/@balitrips.sa
    - link "WhatsApp":
      - /url: https://wa.me/966552472655
  - navigation "Quick links":
    - heading "Quick links" [level=2]
    - list:
      - listitem:
        - link "Home":
          - /url: /en
      - listitem:
        - link "Services":
          - /url: /en/services
      - listitem:
        - link "Interactive Map":
          - /url: /en/map
      - listitem:
        - link "Activities":
          - /url: /en/activities
      - listitem:
        - link "Itineraries":
          - /url: /en/itineraries
      - listitem:
        - link "Articles":
          - /url: /en/blog
      - listitem:
        - link "About":
          - /url: /en/about
  - navigation "Policies":
    - heading "Policies" [level=2]
    - list:
      - listitem:
        - link "Policies centre":
          - /url: /en/policies
      - listitem:
        - link "Privacy policy":
          - /url: /en/privacy
      - listitem:
        - link "Terms & conditions":
          - /url: /en/terms
      - listitem:
        - link "Cancellation & refund policy":
          - /url: /en/refund
      - listitem:
        - link "Payment policy":
          - /url: /en/payment-policy
      - listitem:
        - link "Platform use policy":
          - /url: /en/platform-use
      - listitem:
        - link "Map use policy":
          - /url: /en/map-use
      - listitem:
        - link "Cookie preferences":
          - /url: /en/cookies
      - listitem:
        - link "Image credits":
          - /url: /en/credits
  - heading "General information" [level=2]
  - list "General information":
    - listitem:
      - link "Frequently asked questions":
        - /url: /en/faq
    - listitem:
      - link "Contact us":
        - /url: /en/contact
    - listitem:
      - link "Help center":
        - /url: /en/help
    - listitem:
      - link "Payment methods":
        - /url: /en/payment-methods
      - list "We accept":
        - listitem:
          - img "Visa"
        - listitem:
          - img "Mastercard"
        - listitem:
          - img "mada"
        - listitem:
          - img "Apple Pay"
        - listitem:
          - img "Tamara"
        - listitem:
          - img "Madfu"
    - listitem:
      - link "+966 55 247 2655":
        - /url: https://wa.me/966552472655
      - link "hello@balitrips.co":
        - /url: mailto:hello@balitrips.co
  - img "Bali Trips"
  - text: © 2026 Bali Trips LLC. All rights reserved.
- link "Chat with us on WhatsApp (opens in a new tab)":
  - /url: https://wa.me/966552472655
  - text: Chat with us
- button "Open the Bali Trips assistant": Ask AI
- region "Cookies":
  - heading "Cookies" [level=2]
  - paragraph:
    - text: We use necessary cookies to run the site, and optional ones for statistics and ads with your permission.
    - link "Cookie policy":
      - /url: /en/cookies
  - button "Settings"
  - button "Necessary only"
  - button "Accept all"
- status
- alert
```

# Test source

```ts
  1   | import { type Page } from '@playwright/test'
  2   | 
  3   | import { expect, test } from './support/fixtures'
  4   | 
  5   | import { closeDb, db, orderStatus } from './support/db'
  6   | 
  7   | /**
  8   |  * C2 — the whole purchase path in the payment test mode CI supports (the
  9   |  * sandbox provider, whose 3-D Secure page stands in for Stripe test mode):
  10  |  *
  11  |  *  1. itinerary: «Itinerary only» → continue → pay → the PDF is in the
  12  |  *     account and downloads as a real PDF (desktop and phone);
  13  |  *  2. an activity package (tier): choose → date → time → trip → pay →
  14  |  *     confirmation;
  15  |  *  3. a package: date → trip → pay → confirmation.
  16  |  *
  17  |  * Run by the purchase job of .github/workflows/preview-shots.yml against the
  18  |  * server it starts (`E2E_BASE_URL`).
  19  |  */
  20  | 
  21  | // BT-1234 since Dec 2026 (older orders keep BT-YYYY-NNNN).
  22  | const ORDER_NUMBER = /\bBT-(?:\d{4}-)?\d{4,}\b/
  23  | 
  24  | async function signUp(page: Page, tag: string): Promise<void> {
  25  |   const stamp = `${Date.now()}`.slice(-7) + `${Math.floor(Math.random() * 90 + 10)}`
  26  |   await page.goto('/en/register')
  27  |   await page.locator('input[autocomplete="name"]').fill('Purchase Check')
  28  |   await page.locator('input[autocomplete="email"]').fill(`buy-${tag}-${stamp}@example.com`)
  29  |   // Dial-code picker + national number (the single tel box is gone, Dec 2026).
  30  |   await page.locator('div:has(> input[autocomplete="tel-national"]) select').selectOption('ID')
  31  |   await page.locator('input[autocomplete="tel-national"]').fill(`812${stamp.slice(-8)}`)
  32  |   const pw = page.locator('input[autocomplete="new-password"]')
  33  |   await pw.nth(0).fill('Bali-Trips-2026!')
  34  |   await pw.nth(1).fill('Bali-Trips-2026!')
  35  |   await page
  36  |     .locator('form:has(input[autocomplete="new-password"]) button[type="submit"]')
  37  |     .first()
  38  |     .click()
  39  |   await expect(page, 'sign-up did not leave the register page').not.toHaveURL(/\/register/, {
  40  |     timeout: 30_000,
  41  |   })
  42  | }
  43  | 
  44  | /** Checkout → pay in the sandbox → confirmation; returns the paid order number. */
  45  | async function payTrip(page: Page): Promise<string> {
  46  |   await page.goto('/en/checkout')
  47  |   const toReview = page.getByRole('button', { name: 'Continue to review' })
  48  |   await expect(toReview, 'checkout did not open with the trip').toBeVisible()
  49  |   await toReview.click()
  50  |   await page.locator('input[name="terms"]').check()
  51  |   // Owner, Dec 2026: review and pay are one step.
  52  |   // The gateway only takes SAR: the review-and-pay step says so, with the amount
  53  |   // (written with the riyal sign ⃁ since Dec 2026, «SAR» before).
  54  |   const chargeNote = page.locator('[data-testid="charge-note"]')
  55  |   await expect(chargeNote.first(), 'no SAR charge note on the payment step').toContainText(
  56  |     /charged in Saudi riyals: \S*(?:SAR|\u20C1)\s?[\d,.]+/,
  57  |   )
  58  |   await expect(page.getByRole('button', { name: /^Pay/ })).toContainText(/SAR|\u20C1/)
  59  |   await page.getByRole('button', { name: /^Pay/ }).click()
  60  | 
  61  |   await expect(page, 'no payment was started').toHaveURL(/\/api\/payments\/sandbox\/challenge/, {
  62  |     timeout: 30_000,
  63  |   })
  64  |   await page.getByRole('button', { name: 'Approve' }).click()
  65  |   await page.waitForURL(/\/checkout\/confirmation\//, { timeout: 60_000 })
  66  | 
  67  |   const orderNumber = ORDER_NUMBER.exec(page.url())?.[0] ?? ''
  68  |   expect(orderNumber, 'the confirmation URL carries no order number').not.toBe('')
  69  |   await expect(page.getByText(orderNumber).first()).toBeVisible()
  70  |   await expect
  71  |     .poll(() => orderStatus(orderNumber), { timeout: 60_000, message: 'order never paid' })
  72  |     .toMatch(/paid|confirmed|authorized/)
  73  |   // Bookings are only authorised until the supplier confirms (client, Oct
  74  |   // 2026); digital products are paid at once.
  75  |   await expect(page.getByRole('heading', { name: /Payment successful|Amount held/ })).toBeVisible({
  76  |     timeout: 30_000,
  77  |   })
  78  |   return orderNumber
  79  | }
  80  | 
  81  | /**
  82  |  * Pick an open day well ahead. Near the end of a month the months on screen
  83  |  * (one on mobile) can hold fewer than four open days, so the calendar is
  84  |  * moved one month forward first: that month is always entirely ahead.
  85  |  */
  86  | async function pickDate(scope: ReturnType<Page['locator']>): Promise<void> {
  87  |   const calendar = scope.locator('.cal').first()
> 88  |   await expect(calendar, 'no calendar').toBeVisible()
      |                                         ^ Error: no calendar
  89  |   await calendar.locator('.cal-nav button').last().click()
  90  |   const month = calendar.locator('.cal-m').last()
  91  |   await month.locator('button.cd:not([disabled]):not(.un)').nth(3).click()
  92  | }
  93  | 
  94  | test.afterAll(async () => {
  95  |   await closeDb()
  96  | })
  97  | 
  98  | test('itinerary pages: no day content, places or PDF links in the public HTML', async ({
  99  |   request,
  100 | }) => {
  101 |   const rows = await db()<{ id: string; slug: string }[]>`
  102 |     select id, slug from itineraries
  103 |     where status = 'published' and deleted_at is null order by created_at limit 3`
  104 |   for (const row of rows) {
  105 |     // Every name the plan is made of: day titles, activities, linked places.
  106 |     const secrets = await db()<{ text: string }[]>`
  107 |       select v.text from (
  108 |         select jsonb_each_text(d.title) as kv from itinerary_days d where d.itinerary_id = ${row.id}
  109 |         union all
  110 |         select jsonb_each_text(a.name) from itinerary_days d
  111 |           join activities a on a.id = d.activity_id where d.itinerary_id = ${row.id}
  112 |         union all
  113 |         select jsonb_each_text(p.name) from itinerary_day_places dp
  114 |           join itinerary_days d on d.id = dp.day_id
  115 |           join map_places p on p.id = dp.place_id where d.itinerary_id = ${row.id}
  116 |       ) s, lateral (select (s.kv).value as text) v
  117 |       where length((s.kv).value) >= 6`
  118 |     for (const locale of ['ar', 'en']) {
  119 |       // Site chrome (menus, the message bundle) names famous spots on every
  120 |       // page; only what this page adds counts.
  121 |       const chrome = await (await request.get(`/${locale}/contact`)).text()
  122 |       const html = await (await request.get(`/${locale}/itineraries/${row.slug}`)).text()
  123 |       expect(html).not.toContain('linkedPlaceIds')
  124 |       expect(html).not.toMatch(/\.pdf\b|\/file\b|uploadedPdf/i)
  125 |       for (const secret of secrets) {
  126 |         if (chrome.includes(secret.text)) continue
  127 |         expect(html, `"${secret.text}" leaked on /${locale}/itineraries/${row.slug}`).not.toContain(
  128 |           secret.text,
  129 |         )
  130 |       }
  131 |     }
  132 |   }
  133 | })
  134 | 
  135 | test('itinerary: choose a package, continue, pay, download the PDF', async ({ page }) => {
  136 |   const [row] = await db()<{ slug: string }[]>`
  137 |     select i.slug from itineraries i
  138 |     where i.status = 'published' and i.deleted_at is null and i.sale_digital
  139 |       and exists (select 1 from itinerary_documents d where d.itinerary_id = i.id)
  140 |     order by i.created_at limit 1`
  141 |   expect(row, 'no published itinerary with a rendered PDF').toBeDefined()
  142 | 
  143 |   await signUp(page, 'itin')
  144 |   await page.goto(`/en/itineraries/${row?.slug}`)
  145 | 
  146 |   // Phase 2: the package box — «Itinerary only», then «Continue» → checkout.
  147 |   const box = page.locator('#it-buy')
  148 |   await box.getByRole('radio', { name: /Itinerary only/ }).check()
  149 |   await box.getByRole('button', { name: 'Continue' }).first().click()
  150 |   await page.waitForURL(/\/checkout/, { timeout: 30_000 })
  151 | 
  152 |   const orderNumber = await payTrip(page)
  153 | 
  154 |   await page.goto('/en/account/schedules')
  155 |   await expect(page.getByText(orderNumber).first()).toBeVisible()
  156 |   const download = page.getByRole('link', { name: 'Download PDF' }).first()
  157 |   const href =
  158 |     (await download.count()) > 0
  159 |       ? await download.getAttribute('href')
  160 |       : (await page.getByRole('link', { name: 'View' }).first().getAttribute('href'))?.replace(
  161 |           /\/view$/,
  162 |           '/file',
  163 |         )
  164 |   expect(href, 'the account offers no PDF').toBeTruthy()
  165 |   const response = await page.request.get(href ?? '', { headers: { 'x-bt-viewer': '1' } })
  166 |   expect(response.status(), `PDF request ${href}`).toBe(200)
  167 |   expect(response.headers()['content-type']).toContain('application/pdf')
  168 |   expect((await response.body()).subarray(0, 4).toString()).toBe('%PDF')
  169 | })
  170 | 
  171 | test('activity package: choose, date, time, pay, confirmation', async ({ page }) => {
  172 |   const [row] = await db()<{ slug: string }[]>`
  173 |     select a.slug from activities a
  174 |     where a.status = 'published' and a.deleted_at is null
  175 |       and exists (select 1 from activity_tiers t where t.activity_id = a.id)
  176 |     order by a.sort_order limit 1`
  177 |   expect(row, 'no published activity with packages').toBeDefined()
  178 | 
  179 |   await signUp(page, 'act')
  180 |   await page.goto(`/en/activities/${row?.slug}`)
  181 |   // The packages are a list of choices (activity page v4, Dec 2026).
  182 |   await page.locator('#packages [role="radio"]:not([disabled])').first().click()
  183 |   await pickDate(page.locator('body'))
  184 |   const groups = page.locator('.slots')
  185 |   for (let index = 0; index < (await groups.count()); index += 1) {
  186 |     const slot = groups.nth(index).locator('button.slot:not([disabled])').first()
  187 |     if ((await slot.count()) > 0) await slot.click()
  188 |   }
```