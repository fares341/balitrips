/**
 * Apply the owner's Google Maps lists to the map (Dec 2026): one plan row
 * per list place, made by matching his 24 lists with the map inventory
 * (see `src/lib/map/owner-lists.ts` for the plan.csv format).
 *
 * Run inside the production worker container:
 *
 *   node_modules/.bin/tsx --conditions=react-server \
 *     --require ./scripts/data-jobs/server-only-shim.cjs \
 *     scripts/apply-owner-lists.ts --plan=/data/owner-plan.csv \
 *     [--report=/data/owner-plan-report.csv] [--apply]
 *
 * DRY RUN BY DEFAULT: reads the database and prints what would change.
 *
 * Per row:
 *   update  the place (by slug) gets the plan's main category, extra
 *           categories and restaurant sections (both replaced, so a re-run
 *           changes nothing), is un-hidden, and empty description locales
 *           are filled from short_*. Names, photos and anything set in
 *           Studio stay.
 *   create  a new published place (names, point, region from the point,
 *           short description, the Google Maps link in internal notes);
 *           a slug that already exists is treated as update.
 *
 * Each changed place gets one audit row, in its own transaction; access
 * (free/VIP) follows the category through syncPlaceAccess(). Hiding the
 * places that are on no list is a separate step:
 *   scripts/hide-places-not-in-allowlist.ts --allow=<this plan> --keep-category=activities
 * Then scripts/google-match.ts gives the new places their Google photos.
 */

import { readFileSync, writeFileSync } from 'node:fs'

import { and, eq, inArray, isNull, sql } from 'drizzle-orm'

import { db } from '@/db'
import {
  auditLog,
  categories,
  mapPlaceExtraCategories,
  mapPlaces,
  mapPlaceSubcategories,
  regions,
} from '@/db/schema'
import { syncPlaceAccess } from '@/lib/content/map-access'
import { diffKeys, mapsLinkFor, parsePlan, type PlanRow } from '@/lib/map/owner-lists'
import { RESTAURANTS_KEY } from '@/lib/map/sections'
import { csvCell, mergeLocalized, regionFor } from '@/lib/place-content/new-places'

const argv = process.argv.slice(2)
const flag = (name: string) => argv.includes(`--${name}`)
const value = (name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

const SOURCE = 'scripts/apply-owner-lists.ts'

interface ReportLine {
  slug: string
  outcome: 'created' | 'updated' | 'unchanged' | 'skipped' | 'error'
  detail: string
}

async function main(): Promise<number> {
  const planPath = value('plan')
  const apply = flag('apply')
  if (!planPath) {
    console.error('usage: apply-owner-lists.ts --plan=<plan.csv> [--report=<out.csv>] [--apply]')
    return 2
  }

  const cats = await db
    .select({
      id: categories.id,
      key: categories.key,
      label: categories.label,
      parentId: categories.parentId,
      status: categories.status,
    })
    .from(categories)
  const active = cats.filter((c) => c.status === 'active')
  const byKey = new Map(active.map((c) => [c.key, c]))
  const keyById = new Map(cats.map((c) => [c.id, c.key]))
  const mainKeys = new Set(active.filter((c) => c.parentId === null).map((c) => c.key))
  const restaurants = byKey.get(RESTAURANTS_KEY)
  const sectionIds = new Set(
    restaurants ? active.filter((c) => c.parentId === restaurants.id).map((c) => c.id) : [],
  )

  const plan = parsePlan(readFileSync(planPath, 'utf8'), mainKeys)
  if (plan.headerProblem) {
    console.error(`plan: ${plan.headerProblem}`)
    return 2
  }
  const report: ReportLine[] = plan.problems.map((p) => ({
    slug: p.slug,
    outcome: 'skipped',
    detail: `line ${p.line}: ${p.reason}`,
  }))
  for (const r of report) console.log(`  ! skipped ${r.slug || '(no slug)'} — ${r.detail}`)
  const missingSections = [...new Set(plan.rows.flatMap((r) => r.sections))].filter(
    (key) => !byKey.has(key),
  )
  if (missingSections.length > 0) {
    console.error(`sections missing in the database: ${missingSections.join(', ')}`)
    return 2
  }

  const places = await db
    .select({
      id: mapPlaces.id,
      slug: mapPlaces.slug,
      categoryId: mapPlaces.categoryId,
      isHidden: mapPlaces.isHidden,
      description: mapPlaces.description,
      googleMapsCid: mapPlaces.googleMapsCid,
    })
    .from(mapPlaces)
    .where(isNull(mapPlaces.deletedAt))
  const placeBySlug = new Map(places.map((p) => [p.slug, p]))
  const ids = places.map((p) => p.id)
  const extraRows =
    ids.length === 0
      ? []
      : await db
          .select({
            placeId: mapPlaceExtraCategories.placeId,
            categoryId: mapPlaceExtraCategories.categoryId,
          })
          .from(mapPlaceExtraCategories)
  const sectionRows =
    ids.length === 0
      ? []
      : await db
          .select({
            placeId: mapPlaceSubcategories.placeId,
            categoryId: mapPlaceSubcategories.categoryId,
          })
          .from(mapPlaceSubcategories)
  const group = (rows: { placeId: string; categoryId: string }[]) => {
    const out = new Map<string, string[]>()
    for (const r of rows) {
      const key = keyById.get(r.categoryId)
      if (!key) continue
      out.set(r.placeId, [...(out.get(r.placeId) ?? []), key])
    }
    return out
  }
  const extrasOf = group(extraRows)
  const sectionsOf = group(sectionRows.filter((r) => sectionIds.has(r.categoryId)))

  const regionRows = await db
    .select({
      id: regions.id,
      key: regions.key,
      label: regions.label,
      centerLat: regions.centerLat,
      centerLon: regions.centerLon,
      radiusKm: regions.radiusKm,
      status: regions.status,
    })
    .from(regions)
  const activeRegions = regionRows.filter((r) => r.status === 'active')

  console.log(
    `\n  ${apply ? 'APPLY' : 'DRY RUN'} — ${plan.rows.length} plan rows, ${plan.problems.length} skipped\n`,
  )
  const counts = { created: 0, updated: 0, unchanged: 0 }

  const idsFor = (keys: readonly string[]) => keys.map((k) => byKey.get(k)!.id)

  async function update(row: PlanRow, place: (typeof places)[number]): Promise<ReportLine> {
    const cat = byKey.get(row.category)!
    const changes: string[] = []
    const catBefore = place.categoryId ? (keyById.get(place.categoryId) ?? '?') : 'none'
    if (place.categoryId !== cat.id) changes.push(`category ${catBefore} → ${row.category}`)
    if (place.isHidden) changes.push('un-hide')
    const extra = diffKeys(extrasOf.get(place.id) ?? [], row.extra)
    if (extra.add.length || extra.remove.length)
      changes.push(`extra +[${extra.add.join(' ')}] -[${extra.remove.join(' ')}]`)
    const sec = diffKeys(sectionsOf.get(place.id) ?? [], row.sections)
    if (sec.add.length || sec.remove.length)
      changes.push(
        `sections +[${sec.add.map((k) => k.replace(/^restaurants-/, '')).join(' ')}] -[${sec.remove.map((k) => k.replace(/^restaurants-/, '')).join(' ')}]`,
      )
    const desc = mergeLocalized(place.description, row.short, false)
    if (desc.changed) changes.push('description')
    // The list entry's CID: «Get directions» opens that exact place (0063).
    const cidChanged = row.cid !== '' && place.googleMapsCid !== row.cid
    if (cidChanged) changes.push('google maps link')
    if (changes.length === 0) {
      counts.unchanged++
      return { slug: row.slug, outcome: 'unchanged', detail: '' }
    }
    if (apply) {
      await db.transaction(async (tx) => {
        await tx
          .update(mapPlaces)
          .set({
            categoryId: cat.id,
            category: cat.label,
            isHidden: false,
            ...(desc.changed ? { description: desc.next } : {}),
            ...(cidChanged ? { googleMapsCid: row.cid } : {}),
            updatedAt: new Date(),
          })
          .where(eq(mapPlaces.id, place.id))
        if (extra.remove.length)
          await tx
            .delete(mapPlaceExtraCategories)
            .where(
              and(
                eq(mapPlaceExtraCategories.placeId, place.id),
                inArray(mapPlaceExtraCategories.categoryId, idsFor(extra.remove)),
              ),
            )
        if (extra.add.length)
          await tx
            .insert(mapPlaceExtraCategories)
            .values(idsFor(extra.add).map((categoryId) => ({ placeId: place.id, categoryId })))
            .onConflictDoNothing()
        if (sec.remove.length)
          await tx
            .delete(mapPlaceSubcategories)
            .where(
              and(
                eq(mapPlaceSubcategories.placeId, place.id),
                inArray(mapPlaceSubcategories.categoryId, idsFor(sec.remove)),
              ),
            )
        if (sec.add.length)
          await tx
            .insert(mapPlaceSubcategories)
            .values(idsFor(sec.add).map((categoryId) => ({ placeId: place.id, categoryId })))
            .onConflictDoNothing()
        await tx.insert(auditLog).values({
          actorId: null,
          action: 'map_place.owner_lists',
          entityType: 'map_place',
          entityId: place.id,
          before: {
            category: catBefore,
            isHidden: place.isHidden,
            extra: extrasOf.get(place.id) ?? [],
            sections: sectionsOf.get(place.id) ?? [],
            description: place.description,
          },
          after: {
            category: row.category,
            isHidden: false,
            extra: row.extra,
            sections: row.sections,
            list: row.list,
            source: SOURCE,
          },
        })
        if (place.categoryId !== cat.id) await syncPlaceAccess(tx, sql`mp.id = ${place.id}`)
      })
    }
    counts.updated++
    return { slug: row.slug, outcome: 'updated', detail: changes.join('; ') }
  }

  async function create(row: PlanRow): Promise<ReportLine> {
    const cat = byKey.get(row.category)!
    const point = { lat: row.lat!, lon: row.lon! }
    const region = regionFor(point, '', activeRegions)
    const detail = `${row.category}${row.extra.length ? ` +${row.extra.join('+')}` : ''}, region ${region?.key ?? 'none'}`
    if (apply) {
      const hasText = Object.values(row.short).some((v) => v !== '')
      await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(mapPlaces)
          .values({
            slug: row.slug,
            name: {
              en: row.name.en,
              ar: row.name.ar || row.name.en,
              id: row.name.id || row.name.en,
            },
            category: cat.label,
            description: hasText ? row.short : null,
            lat: point.lat,
            lon: point.lon,
            regionId: region?.id ?? null,
            categoryId: cat.id,
            requiredEntitlement: 'map_access',
            googleMapsCid: row.cid || null,
            internalNotes: [
              `Imported by ${SOURCE}`,
              row.list && `Owner's Google Maps list: ${row.list}`,
              row.cid && `Google Maps: ${mapsLinkFor(row.cid)}`,
            ]
              .filter(Boolean)
              .join('\n'),
            status: 'published',
            publishedAt: new Date(),
          })
          .returning()
        const r = created!
        if (row.extra.length)
          await tx
            .insert(mapPlaceExtraCategories)
            .values(idsFor(row.extra).map((categoryId) => ({ placeId: r.id, categoryId })))
            .onConflictDoNothing()
        if (row.sections.length)
          await tx
            .insert(mapPlaceSubcategories)
            .values(idsFor(row.sections).map((categoryId) => ({ placeId: r.id, categoryId })))
            .onConflictDoNothing()
        await tx.insert(auditLog).values({
          actorId: null,
          action: 'map_place.create',
          entityType: 'map_place',
          entityId: r.id,
          before: null,
          after: { ...r, extra: row.extra, sections: row.sections, source: SOURCE },
        })
        await syncPlaceAccess(tx, sql`mp.id = ${r.id}`)
      })
    }
    counts.created++
    return { slug: row.slug, outcome: 'created', detail }
  }

  for (const [n, row] of plan.rows.entries()) {
    const prefix = `  [${String(n + 1).padStart(3)}/${plan.rows.length}] ${row.slug.padEnd(48)}`
    try {
      const place = placeBySlug.get(row.slug)
      let line: ReportLine
      if (place) line = await update(row, place)
      else if (row.action === 'update')
        line = { slug: row.slug, outcome: 'skipped', detail: 'no place with this slug' }
      else line = await create(row)
      report.push(line)
      if (line.outcome !== 'unchanged')
        console.log(`${prefix} ${line.outcome.toUpperCase()} ${line.detail}`)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      report.push({ slug: row.slug, outcome: 'error', detail })
      console.log(`${prefix} ERROR ${detail}`)
    }
  }

  const reportPath = value('report') ?? `owner-plan-report-${Date.now()}.csv`
  writeFileSync(
    reportPath,
    [
      'slug,outcome,detail',
      ...report.map((r) => [r.slug, r.outcome, r.detail].map(csvCell).join(',')),
    ].join('\n') + '\n',
  )
  const errors = report.filter((r) => r.outcome === 'error').length
  const skipped = report.filter((r) => r.outcome === 'skipped').length
  console.log(
    `\n  ${apply ? 'done' : 'would do'}: ${counts.created} new, ${counts.updated} updated, ${counts.unchanged} unchanged, ${skipped} skipped, ${errors} errors\n  report: ${reportPath}${apply ? '\n  map cache refreshes within 60 s' : '\n  nothing written (add --apply)'}\n`,
  )
  return errors > 0 ? 1 : 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
