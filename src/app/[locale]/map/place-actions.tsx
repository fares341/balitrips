'use client'

/**
 * "احفظ" و"أضف إلى رحلتي" — في بطاقة المكان على الخريطة وفي صفحة المكان.
 *
 * الخادم هو من يقرر (`../_actions/places.ts`): الزر لا يعرف إن كانت الباقة
 * تسمح، ويعرض ما يعيده الخادم — بما في ذلك "سجّل الدخول" أو "رقِّ باقتك".
 */

import { useEffect, useState, useTransition, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import { Button, LinkButton } from '@/components/bt'
import { Icon } from '@/components/ui'
import { useToast } from '@/components/shared/toast'
import {
  FAVORITES_CHANGED_EVENT,
  favoriteKey,
  setFavorite,
  useFavorites,
} from '@/components/bt/favorites-store'

import {
  addPlaceToTrip,
  placeUserState,
  toggleFavoritePlace,
  type PlaceActionResult,
} from '../_actions/places'

const MESSAGE: Record<string, string> = {
  saved: 'map_saved',
  removed: 'map_unsaved',
  added: 'map_trip_added',
  already: 'map_trip_already',
  signed_out: 'map_need_signin',
  upgrade: 'map_need_plan',
  not_allowed: 'map_not_allowed',
  not_found: 'map_not_allowed',
}

export function PlaceActions({
  placeId,
  canFavorite,
  canAddToTrip,
  layout = 'grid',
  children,
}: {
  placeId: string
  canFavorite: boolean
  canAddToTrip: boolean
  /**
   * `grid`: two columns (map side card). `stack`: full-width column (place
   * page). `row`: one row of equal, thumb-sized buttons (phone place card).
   */
  layout?: 'grid' | 'stack' | 'row'
  /** Extra buttons placed in the same group (Details, Directions…). */
  children?: ReactNode
}) {
  const t = useTranslations()
  const { toast } = useToast()
  const [pending, startTransition] = useTransition()
  const [result, setResult] = useState<PlaceActionResult | null>(null)
  const [saved, setSaved] = useState(false)
  const [inTrip, setInTrip] = useState(false)

  // الحالة الحقيقية من الخادم: الزر يعرض "محفوظ" لمكان محفوظ، فلا يحذفه أحد بالخطأ.
  // المكوّن يُعاد تركيبه لكل مكان (`key={place.id}`)، فلا حالة قديمة تُصفَّر هنا.
  useEffect(() => {
    let live = true
    void placeUserState(placeId)
      .then((state) => {
        if (!live || state === null) return
        setSaved(state.saved)
        setInTrip(state.inTrip)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [placeId])

  const run = (action: (id: string) => Promise<PlaceActionResult>) =>
    startTransition(async () => {
      // Offline, or the server refused: say so, never lose the page to it.
      const next = await action(placeId).catch(() => null)
      if (next === null) {
        toast(t('c_error'), { error: true })
        return
      }
      setResult(next)
      if (next.ok && next.state === 'saved') setSaved(true)
      if (next.ok && next.state === 'removed') setSaved(false)
      if (next.ok && (next.state === 'added' || next.state === 'already')) setInTrip(true)
    })

  const key = result === null ? null : MESSAGE[result.ok ? result.state : result.reason]

  return (
    <div className="mp-actions-wrap">
      <div className={layout === 'grid' ? 'mp-actions' : `mp-actions is-${layout}`}>
        {children}
        {canAddToTrip && (
          <Button
            variant="primary"
            size="sm"
            icon={inTrip ? 'check' : 'plus'}
            disabled={pending || inTrip}
            onClick={() => run(addPlaceToTrip)}
          >
            {inTrip ? t('map_trip_already') : t('bt_add_trip')}
          </Button>
        )}
        {canFavorite && (
          <Button
            variant="ghost"
            size="sm"
            icon="heart"
            disabled={pending}
            aria-pressed={saved}
            onClick={() => run(toggleFavoritePlace)}
          >
            {saved ? t('mp_faved') : t('map_save')}
          </Button>
        )}
      </div>
      {key !== null && key !== undefined && (
        <p role="status" className="muted mp-action-note">
          {t(key)}{' '}
          {result?.ok === false && result.reason === 'signed_out' && (
            <LinkButton href="/account" variant="ghost" size="sm">
              {t('map_signin')}
            </LinkButton>
          )}
          {result?.ok === false && result.reason === 'upgrade' && (
            <LinkButton href="/plans" variant="ghost" size="sm">
              {t('mp_unlock')}
            </LinkButton>
          )}
          {result?.ok === true && (result.state === 'added' || result.state === 'already') && (
            <LinkButton href="/account/trip" variant="ghost" size="sm">
              {t('acct_nav_trip')}
            </LinkButton>
          )}
        </p>
      )}
    </div>
  )
}

/**
 * The heart on a map card and in the place sheet. Same favourites as every
 * other heart on the site (`favorites-store`): saved shows on every card at
 * once, the header counter follows, and each tap answers with a toast
 * (owner, 20 Dec 2026: «the heart doesn't work» — it changed colour only on
 * the front card and a refusal sent the visitor to another page unasked).
 */
export function FavoriteHeart({ placeId }: { placeId: string; active?: boolean }) {
  const t = useTranslations()
  const { toast } = useToast()
  const favorites = useFavorites()
  const [pending, startTransition] = useTransition()
  const key = favoriteKey('place', placeId)
  const saved = favorites.keys.has(key)
  const signIn = () =>
    toast(t('bt_fav_signin'), { link: { href: '/account', label: t('bt_login') } })

  return (
    <button
      type="button"
      className="mp-heart"
      aria-pressed={saved}
      aria-label={saved ? t('mp_faved') : t('map_save')}
      aria-busy={pending || undefined}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (pending) return
        if (favorites.loaded && !favorites.signedIn) {
          signIn()
          return
        }
        // Answer the tap at once; the server's word follows.
        setFavorite(key, !saved)
        startTransition(async () => {
          // An error thrown in a transition replaces the whole page with the
          // 500 screen: with no connection, a tap on a heart lost the map.
          const next = await toggleFavoritePlace(placeId).catch(() => null)
          if (next === null) {
            setFavorite(key, saved)
            toast(t('c_error'), { error: true })
            return
          }
          if (next.ok) {
            const now = next.state === 'saved'
            setFavorite(key, now)
            toast(
              t(now ? 'bt_fav_added' : 'bt_fav_removed'),
              now ? { link: { href: '/account/favorites', label: t('bt_view') } } : {},
            )
            window.dispatchEvent(new Event(FAVORITES_CHANGED_EVENT))
            return
          }
          setFavorite(key, saved)
          window.dispatchEvent(new Event(FAVORITES_CHANGED_EVENT))
          if (next.reason === 'signed_out') signIn()
          else if (next.reason === 'upgrade')
            toast(t('bt_fav_upgrade'), {
              error: true,
              link: { href: '/plans', label: t('bt_view') },
            })
          else toast(t('c_error'), { error: true })
        })
      }}
    >
      <Icon name="heart" size={20} />
    </button>
  )
}
