'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'

import { SESSION_WINDOW_MS } from '@/lib/whatsapp/inbound'
import type { ConversationRow, InboxTemplate, Thread, ThreadMessage } from '@/lib/whatsapp/inbox'

import { useAdminT } from '../../../_ui/i18n-provider'
import {
  inboxSnapshot,
  inboxTemplates,
  normaliseInboxNumber,
  sendInboxFileAction,
  sendInboxReply,
  type InboxSnapshot,
} from './actions'

/**
 * The live WhatsApp inbox: conversation list on one side, the open thread
 * and the reply box on the other (one at a time on a phone). It asks the
 * server for a fresh snapshot every few seconds while the tab is visible,
 * and right after sending; no extra service is needed for "live".
 */

const POLL_MS = 4000
const MAX_FILE_BYTES = 24 * 1024 * 1024
/** WhatsApp's / Mazbot's 24-hour refusal, shown in plain words. */
const WINDOW_REFUSED = /outside_24h_window|131047|re-?engagement|last 24 hours/i

function size(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`
}
const HIDDEN_POLL_MS = 20000

function initials(name: string | null, phone: string): string {
  const source = (name ?? '').trim()
  if (source === '') return phone.slice(-2)
  const parts = source.split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase()
}

function shownPhone(phone: string): string {
  return `+${phone}`
}

function sameDay(a: Date, b: Date): boolean {
  return a.toDateString() === b.toDateString()
}

function duration(ms: number, locale: string): string {
  const minutes = Math.max(1, Math.round(ms / 60000))
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  const fmt = (value: number, unit: 'hour' | 'minute') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(value)
  return hours > 0
    ? `${fmt(hours, 'hour')} ${rest > 0 ? fmt(rest, 'minute') : ''}`.trim()
    : fmt(minutes, 'minute')
}

function Ticks({ status, label }: { status: string; label: string }) {
  if (status === 'failed')
    return (
      <span className="wai-tick bad" title={label}>
        !
      </span>
    )
  if (status === 'queued')
    return (
      <span className="wai-tick" title={label}>
        🕓
      </span>
    )
  const double = status === 'delivered' || status === 'read'
  return (
    <span
      className={`wai-tick${status === 'read' ? ' read' : ''}`}
      title={label}
      aria-label={label}
    >
      {double ? '✓✓' : '✓'}
    </span>
  )
}

export function InboxClient({
  initial,
  initialPhone,
  webhookHint,
  links,
}: {
  initial: InboxSnapshot
  initialPhone: string | null
  webhookHint: React.ReactNode
  /** Studio paths (the admin base is configurable). */
  links: { media: string; customers: string }
}) {
  const { t, intl, dir } = useAdminT()
  const [snapshot, setSnapshot] = useState(initial)
  const [phone, setPhone] = useState<string | null>(initialPhone)
  const [search, setSearch] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [withAutomations, setWithAutomations] = useState(true)
  const [online, setOnline] = useState(true)
  const [text, setText] = useState('')
  const [templateMode, setTemplateMode] = useState(false)
  const [templateId, setTemplateId] = useState('')
  const [templateParams, setTemplateParams] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [newNumber, setNewNumber] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [templates, setTemplates] = useState<InboxTemplate[] | null>(null)
  const [dragging, setDragging] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const [sending, startSending] = useTransition()
  const scroller = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const busy = useRef(false)
  // Server time (ms) for the 24-hour countdown: moved by the snapshots and a
  // 30-second tick, never read from the clock during render.
  const [now, setNow] = useState(initial.now)

  // Keep the latest filters for the poller without restarting it.
  const filters = useRef({ phone, search, unreadOnly, withAutomations })
  useEffect(() => {
    filters.current = { phone, search, unreadOnly, withAutomations }
  }, [phone, search, unreadOnly, withAutomations])

  useEffect(() => {
    const id = setInterval(() => setNow((value) => value + 30_000), 30_000)
    return () => clearInterval(id)
  }, [])

  const refresh = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const f = filters.current
      const next = await inboxSnapshot({
        phone: f.phone,
        search: f.search,
        unreadOnly: f.unreadOnly,
        withAutomations: f.withAutomations,
        markRead: document.visibilityState === 'visible',
      })
      setNow(next.now)
      // A reply for a conversation that is no longer open is dropped.
      if (filters.current.phone === f.phone) setSnapshot(next)
      setOnline(true)
    } catch {
      setOnline(false)
    } finally {
      busy.current = false
    }
  }, [])

  // The poller: fast while visible, slow in the background, at once on return.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const loop = () => {
      timer = setTimeout(
        async () => {
          await refresh()
          loop()
        },
        document.visibilityState === 'visible' ? POLL_MS : HIDDEN_POLL_MS,
      )
    }
    loop()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  // Filters / conversation changes ask at once (search lightly debounced).
  useEffect(() => {
    const id = setTimeout(() => void refresh(), search === '' ? 0 : 300)
    return () => clearTimeout(id)
  }, [phone, search, unreadOnly, withAutomations, refresh])

  // Remember the open conversation in the address (shareable, survives reload).
  useEffect(() => {
    const url = new URL(window.location.href)
    if (phone) url.searchParams.set('phone', phone)
    else url.searchParams.delete('phone')
    window.history.replaceState(null, '', url)
  }, [phone])

  const thread: Thread | null =
    snapshot.thread && snapshot.thread.phone === phone ? snapshot.thread : null

  // Stick to the bottom when new messages arrive, unless the user scrolled up.
  const count = thread?.messages.length ?? 0
  useEffect(() => {
    const box = scroller.current
    if (box && atBottom.current) box.scrollTop = box.scrollHeight
  }, [count, phone])

  // The approved templates are loaded the first time the picker opens.
  useEffect(() => {
    if (!templateMode || templates !== null) return
    let live = true
    inboxTemplates()
      .then((list) => live && setTemplates(list))
      .catch(() => live && setTemplates([]))
    return () => {
      live = false
    }
  }, [templateMode, templates])

  const chosenTemplate = templates?.find((item) => item.id === templateId) ?? null

  /** Opens a conversation (or the list, with null) with a clean reply box. */
  const open = (next: string | null) => {
    atBottom.current = true
    setError(null)
    setText('')
    setPhone(next)
  }

  const windowMs =
    thread && thread.lastInboundAt
      ? Math.max(0, new Date(thread.lastInboundAt).getTime() + SESSION_WINDOW_MS - now)
      : 0
  const windowOpen = windowMs > 0
  // Owner, Dec 2026: always free text unless «Send a template» is chosen.
  const useTemplate = templateMode

  const time = useMemo(
    () => new Intl.DateTimeFormat(intl, { hour: '2-digit', minute: '2-digit' }),
    [intl],
  )
  const day = useMemo(
    () => new Intl.DateTimeFormat(intl, { weekday: 'long', day: 'numeric', month: 'long' }),
    [intl],
  )
  const short = useMemo(
    () => new Intl.DateTimeFormat(intl, { day: 'numeric', month: 'short' }),
    [intl],
  )

  const pick = (chosen: File | null | undefined) => {
    if (!chosen) return
    if (chosen.size > MAX_FILE_BYTES) {
      setError(t('wai.err_too_large'))
      return
    }
    setError(null)
    setTemplateMode(false)
    setFile(chosen)
  }

  const send = () => {
    if (!phone || sending) return
    if (file && !useTemplate) {
      const form = new FormData()
      form.set('phone', phone)
      form.set('caption', text)
      form.set('file', file)
      setError(null)
      startSending(async () => {
        const result = await sendInboxFileAction(form)
        if (result.ok) {
          setText('')
          setFile(null)
          if (picker.current) picker.current.value = ''
          atBottom.current = true
        } else {
          setError(result.error)
        }
        await refresh()
      })
      return
    }
    const params = templateParams
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
    if (!useTemplate && text.trim() === '') return
    if (useTemplate && templateId.trim() === '') {
      setError(t('wai.template_id'))
      return
    }
    setError(null)
    startSending(async () => {
      // A template is shown in the thread as the customer sees it: its body
      // with the values filled in (never the text box, which was not sent).
      const filled =
        useTemplate && chosenTemplate?.body
          ? chosenTemplate.body.replace(
              /\{\{\s*(\d+)\s*\}\}/g,
              (match, n: string) => params[Number(n) - 1] ?? match,
            )
          : ''
      const result = await sendInboxReply({
        phone,
        text: useTemplate ? filled : text,
        template: useTemplate ? templateId.trim() : null,
        params: useTemplate ? params : [],
      })
      if (result.ok) {
        if (!useTemplate) setText('')
        if (useTemplate) {
          setTemplateParams('')
          setTemplateMode(false)
        }
        atBottom.current = true
      } else {
        setError(result.error)
      }
      await refresh()
    })
  }

  const openNew = async () => {
    const result = await normaliseInboxNumber(newNumber)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setNewNumber('')
    open(result.phone)
  }

  const kindLabel = (message: ThreadMessage) =>
    message.kind === 'text' || message.kind === 'button' || message.kind === 'template'
      ? null
      : t(
          `wai.kind_${['image', 'video', 'audio', 'document', 'sticker', 'location'].includes(message.kind) ? message.kind : 'other'}`,
        )

  const list = snapshot.conversations
  const current = list.find((row) => row.phone === phone)
  const named = Boolean(thread?.name ?? current?.name)
  const title = thread?.name ?? current?.name ?? (phone ? shownPhone(phone) : '')

  return (
    <div className={`wai${phone ? ' wai-has-thread' : ''}`} dir={dir}>
      <aside className="wai-list" aria-label={t('wai.title')}>
        <div className="wai-list-head">
          <input
            className="a-input"
            type="search"
            value={search}
            placeholder={t('wai.search')}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="wai-filters">
            <label>
              <input
                type="checkbox"
                checked={unreadOnly}
                onChange={(event) => setUnreadOnly(event.target.checked)}
              />{' '}
              {t('wai.unread_only')}
            </label>
            <label>
              <input
                type="checkbox"
                checked={withAutomations}
                onChange={(event) => setWithAutomations(event.target.checked)}
              />{' '}
              {t('wai.with_auto')}
            </label>
          </div>
          <form
            className="wai-new"
            onSubmit={(event) => {
              event.preventDefault()
              void openNew()
            }}
          >
            <input
              className="a-input"
              type="tel"
              dir="ltr"
              value={newNumber}
              placeholder={t('wai.new_chat_hint')}
              aria-label={t('wai.new_chat')}
              onChange={(event) => setNewNumber(event.target.value)}
            />
            <button className="a-btn ghost" type="submit" disabled={newNumber.trim() === ''}>
              {t('wai.new_chat')}
            </button>
          </form>
          <span className={`wai-live${online ? '' : ' off'}`}>
            {online ? t('wai.live') : t('wai.offline')}
          </span>
        </div>
        {list.length === 0 ? (
          <div className="wai-empty">
            <p>{t('wai.empty_list')}</p>
            {webhookHint}
          </div>
        ) : (
          <ul className="wai-convs">
            {list.map((row: ConversationRow) => {
              const at = new Date(row.lastAt)
              return (
                <li key={row.phone}>
                  <button
                    type="button"
                    className={`wai-conv${row.phone === phone ? ' active' : ''}${row.unread > 0 ? ' unread' : ''}`}
                    onClick={() => open(row.phone)}
                  >
                    <span className="wai-avatar" aria-hidden>
                      {initials(row.name, row.phone)}
                    </span>
                    <span className="wai-conv-main">
                      <span className="wai-conv-top">
                        <b>{row.name ?? <bdi dir="ltr">{shownPhone(row.phone)}</bdi>}</b>
                        <time>{sameDay(at, new Date()) ? time.format(at) : short.format(at)}</time>
                      </span>
                      <span className="wai-conv-bottom">
                        <span className="wai-preview" dir="auto">
                          {row.lastDirection === 'out'
                            ? `${row.lastKind === 'auto' ? t('wai.auto') : t('wai.you')}: `
                            : ''}
                          {row.lastBody ?? t(`wai.kind_${row.lastKind}`)}
                        </span>
                        {row.unread > 0 ? <span className="wai-badge">{row.unread}</span> : null}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </aside>

      <section
        className={`wai-thread${dragging ? ' dragging' : ''}`}
        aria-live="polite"
        data-drop={t('wai.drop')}
        onDragOver={(event) => {
          if (!phone || !event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
          setDragging(false)
        }}
        onDrop={(event) => {
          if (!phone) return
          event.preventDefault()
          setDragging(false)
          pick(event.dataTransfer.files?.[0])
        }}
      >
        {phone === null ? (
          <div className="wai-placeholder">{t('wai.pick')}</div>
        ) : (
          <>
            <header className="wai-thread-head">
              <button type="button" className="a-btn ghost wai-back" onClick={() => open(null)}>
                {dir === 'rtl' ? '→' : '←'} {t('wai.back')}
              </button>
              <span className="wai-avatar" aria-hidden>
                {initials(thread?.name ?? null, phone)}
              </span>
              <div className="wai-thread-title">
                <b>{named ? title : <bdi dir="ltr">{title}</bdi>}</b>
                {named ? <bdi dir="ltr">{shownPhone(phone)}</bdi> : null}
              </div>
              <div className="wai-thread-links">
                {thread?.userId ? (
                  <Link className="a-btn ghost" href={`${links.customers}/${thread.userId}`}>
                    {t('wai.customer_page')}
                  </Link>
                ) : null}
                <a
                  className="a-btn ghost"
                  href={`https://wa.me/${phone}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  wa.me
                </a>
              </div>
            </header>

            <div
              className="wai-messages"
              ref={scroller}
              onScroll={(event) => {
                const box = event.currentTarget
                atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80
              }}
            >
              {(thread?.messages ?? []).map((message, index, all) => {
                const at = new Date(message.at)
                const previous = all[index - 1]
                const showDay = !previous || !sameDay(new Date(previous.at), at)
                const label = kindLabel(message)
                const mediaHref =
                  message.mediaId || message.mediaUrl || message.hasStoredFile
                    ? `${links.media}/${message.id}`
                    : null
                return (
                  <div key={`${message.source}-${message.id}`}>
                    {showDay ? <div className="wai-day">{day.format(at)}</div> : null}
                    <div
                      className={`wai-msg ${message.direction}${message.source === 'auto' ? ' auto' : ''}${message.status === 'failed' ? ' failed' : ''}`}
                    >
                      {message.source === 'auto' ? (
                        <span className="wai-tag">
                          {t('wai.auto')}
                          {message.automation ? ` · ${t(`wa.a_${message.automation}`)}` : ''}
                        </span>
                      ) : message.direction === 'out' && message.sentBy ? (
                        <span className="wai-tag">
                          {message.sentBy}
                          {message.template ? ` · ${message.template}` : ''}
                        </span>
                      ) : null}
                      {label ? (
                        <span className="wai-kind">
                          {label}
                          {mediaHref ? (
                            <>
                              {' · '}
                              <a href={mediaHref} target="_blank" rel="noreferrer">
                                {t('wai.open_media')}
                              </a>
                            </>
                          ) : null}
                        </span>
                      ) : null}
                      {message.kind === 'image' && mediaHref ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          className="wai-img"
                          src={mediaHref}
                          alt=""
                          loading="lazy"
                          onLoad={() => {
                            // A photo that loads late must not leave the thread mid-way.
                            const box = scroller.current
                            if (box && atBottom.current) box.scrollTop = box.scrollHeight
                          }}
                        />
                      ) : null}
                      {message.kind === 'audio' && mediaHref ? (
                        <audio className="wai-audio" controls preload="none" src={mediaHref} />
                      ) : null}
                      {message.kind === 'video' && mediaHref ? (
                        <video className="wai-img" controls preload="metadata" src={mediaHref} />
                      ) : null}
                      {message.mediaName && message.kind === 'document' ? (
                        <span className="wai-file" dir="auto">
                          📄 {message.mediaName}
                        </span>
                      ) : null}
                      {message.body ? <p dir="auto">{message.body}</p> : null}
                      {message.status === 'failed' && message.error ? (
                        <span className="wai-error" dir="auto">
                          {WINDOW_REFUSED.test(message.error)
                            ? t('wai.err_window_provider')
                            : message.error}
                        </span>
                      ) : null}
                      <span className="wai-meta">
                        <time>{time.format(at)}</time>
                        {message.direction === 'out' ? (
                          <Ticks
                            status={message.status}
                            label={t(`wai.status_${message.status}`)}
                          />
                        ) : null}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>

            <footer className="wai-compose">
              {thread?.optedOut ? <p className="wai-note warn">{t('wai.opted_out')}</p> : null}
              {windowOpen ? (
                <p className="wai-note">
                  {t('wai.window_open', { time: duration(windowMs, intl) })}
                </p>
              ) : (
                <p className="wai-note warn">{t('wai.window_closed')}</p>
              )}
              {error ? (
                <p className="wai-note bad" role="alert">
                  {error}
                </p>
              ) : null}
              {useTemplate ? (
                <div className="wai-template">
                  {templates && templates.length > 0 ? (
                    <select
                      className="a-select"
                      value={chosenTemplate ? templateId : ''}
                      aria-label={t('wai.template_pick')}
                      onChange={(event) => setTemplateId(event.target.value)}
                    >
                      <option value="">{t('wai.template_pick')}</option>
                      {templates.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} · {item.language} · #{item.id}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="a-input"
                      value={templateId}
                      placeholder={
                        templates === null ? t('wai.template_loading') : t('wai.template_id')
                      }
                      aria-label={t('wai.template_id')}
                      dir="ltr"
                      onChange={(event) => setTemplateId(event.target.value)}
                    />
                  )}
                  {chosenTemplate?.body ? (
                    <p className="wai-template-body" dir="auto">
                      {chosenTemplate.body}
                    </p>
                  ) : null}
                  <textarea
                    className="a-textarea"
                    rows={2}
                    value={templateParams}
                    placeholder={
                      chosenTemplate && chosenTemplate.params > 0
                        ? t('wai.template_params_n', { n: chosenTemplate.params })
                        : t('wai.template_params')
                    }
                    aria-label={t('wai.template_params')}
                    onChange={(event) => setTemplateParams(event.target.value)}
                  />
                </div>
              ) : (
                <>
                  {file ? (
                    <div className="wai-chip">
                      <span dir="auto">
                        {file.type.startsWith('image/')
                          ? '🖼️'
                          : file.type.startsWith('video/')
                            ? '🎬'
                            : file.type.startsWith('audio/')
                              ? '🎵'
                              : '📄'}{' '}
                        {file.name} · {size(file.size)}
                      </span>
                      <button
                        type="button"
                        className="a-btn ghost"
                        onClick={() => {
                          setFile(null)
                          if (picker.current) picker.current.value = ''
                        }}
                      >
                        {t('wai.remove_file')}
                      </button>
                    </div>
                  ) : null}
                  <textarea
                    className="a-textarea wai-box"
                    rows={2}
                    value={text}
                    dir="auto"
                    placeholder={file ? t('wai.caption') : t('wai.placeholder')}
                    aria-label={file ? t('wai.caption') : t('wai.placeholder')}
                    onPaste={(event) => {
                      const pasted = event.clipboardData.files?.[0]
                      if (pasted) {
                        event.preventDefault()
                        pick(pasted)
                      }
                    }}
                    maxLength={4096}
                    onChange={(event) => setText(event.target.value)}
                    onKeyDown={(event) => {
                      if (
                        event.key === 'Enter' &&
                        !event.shiftKey &&
                        !event.nativeEvent.isComposing
                      ) {
                        event.preventDefault()
                        send()
                      }
                    }}
                  />
                </>
              )}
              <div className="wai-compose-actions">
                <div className="wai-compose-tools">
                  <input
                    ref={picker}
                    type="file"
                    hidden
                    onChange={(event) => pick(event.target.files?.[0])}
                  />
                  <button
                    type="button"
                    className="a-btn ghost"
                    aria-label={t('wai.attach')}
                    title={t('wai.attach')}
                    onClick={() => picker.current?.click()}
                  >
                    📎
                  </button>
                  <button
                    type="button"
                    className="a-btn ghost"
                    onClick={() => {
                      setTemplateMode(!templateMode)
                      setFile(null)
                    }}
                  >
                    {templateMode ? t('wai.text_mode') : t('wai.template_mode')}
                  </button>
                </div>
                <button type="button" className="a-btn" onClick={send} disabled={sending}>
                  {sending ? t('wai.sending') : t('wai.send')}
                </button>
              </div>
            </footer>
          </>
        )}
      </section>
    </div>
  )
}
