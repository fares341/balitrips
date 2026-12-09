/**
 * "What are you planning today?" as a travel album (owner, Dec 2026: pick
 * no. 10 of the section mock-ups, after trying no. 12).
 *
 *  - The map, our USP, is a postcard: a wide photo with a BALI postmark and
 *    a strip of tape, then its title, line and button.
 *  - Every other service is a polaroid: a square photo on white card, a
 *    title and a short link, each one tilted a little and taped on, in a
 *    staggered two-column album. New services carry an orange stamp.
 *  - Plain links and CSS only: nothing runs in the browser. Hover (mouse)
 *    straightens a card; reduced motion keeps them still.
 */

import { Icon } from '@/components/ui'
import { BrandImg } from '@/components/ui/brand-img'
import { Link } from '@/i18n/routing'

export type AlbumItem = {
  key: string
  href: string
  image: string
  title: string
  desc: string
  go: string
  isNew?: boolean
  /** Not open yet: the polaroid shows this label (stamp and link line) and is not a link. */
  soon?: string
}

/** The postmark on the postcard: no year, so it never goes out of date. */
function Postmark() {
  return (
    <svg className="sva-pm" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" strokeWidth="3" />
      <circle cx="50" cy="50" r="34" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <text x="50" y="49" textAnchor="middle" fontSize="16" fontWeight="800" fill="currentColor">
        BALI
      </text>
      <text
        x="50"
        y="63"
        textAnchor="middle"
        fontSize="7.5"
        letterSpacing="1.2"
        fill="currentColor"
      >
        INDONESIA
      </text>
      <path d="M2 80 Q26 72 50 80 T98 80" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M2 88 Q26 80 50 88 T98 88" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  )
}

export function SvcAlbum({
  items,
  newLabel,
  labelledBy,
}: {
  items: readonly AlbumItem[]
  newLabel: string
  labelledBy: string
}) {
  const card = items.find((item) => item.key === 'map')
  const polaroids = items.filter((item) => item !== card)

  return (
    <nav className="sva" aria-labelledby={labelledBy}>
      {card ? (
        <Link href={card.href} className="sva-post">
          <span className="sva-tape sva-tape-g" aria-hidden="true" />
          <span className="sva-post-ph">
            <BrandImg src={card.image} alt="" sizes="(min-width: 1024px) 1700px, 92vw" />
          </span>
          <Postmark />
          <span className="sva-post-tx">
            <span className="sva-post-t">{card.title}</span>
            <span className="sva-post-d">{card.desc}</span>
            <span className="btn btn-primary sva-post-go">
              {card.go} <Icon name="arrow" size={15} stroke={2.2} className="flip" />
            </span>
          </span>
        </Link>
      ) : null}
      <div className="sva-grid">
        {polaroids.map((item, index) => {
          const body = (
            <>
              <span className={`sva-tape${index % 2 ? ' sva-tape-g' : ''}`} aria-hidden="true" />
              {item.soon ? (
                <span className="sva-stamp sva-stamp-soon">{item.soon}</span>
              ) : item.isNew ? (
                <span className="sva-stamp">{newLabel}</span>
              ) : null}
              <span className="sva-pol-ph">
                <BrandImg src={item.image} alt="" sizes="(min-width: 1024px) 620px, 46vw" />
              </span>
              <span className="sva-pol-t">{item.title}</span>
              <span className="sva-pol-go">
                {item.soon ?? item.go}
                {item.soon ? null : <Icon name="arrow" size={13} stroke={2.4} className="flip" />}
              </span>
            </>
          )
          // Owner, 9 Dec 2026: a «coming soon» service must not open another page.
          return item.soon ? (
            <div key={item.key} className="sva-pol is-soon">
              {body}
            </div>
          ) : (
            <Link key={item.key} href={item.href} className="sva-pol">
              {body}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
