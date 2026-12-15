import { CircleAlert, Info, LoaderCircle, MapPinCheck, MessageSquare, Pencil, Reply, SendHorizontal, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { useMe } from '../../api/hooks'
import { problemOf, problemText, useAddComment, useComments, useDeleteComment, useEditComment, useVoteComment } from '../../api/socialHooks'
import { Avatar } from '../../components/Avatar'
import { ReportButton } from '../../components/ReportButton'
import { buttonClass } from '../../components/ui/button'
import { formatNumber, formatRelativeTime } from '../../i18n/format'
import { fx } from '../../lib/haptics'
import type { CommentRejection, CommentSort, PlaceComment, SocialProblem } from '../../types'

const MAX_LENGTH = 1000
const MAX_DEPTH = 5

/** A comment and the replies to it, each with its own replies. */
interface Node {
  comment: PlaceComment
  children: Node[]
  /** Replies below it at every depth. */
  size: number
}

/** Who is being answered: the comment, and the card its thread lives in. */
interface ReplyTarget {
  comment: PlaceComment
  rootId: string
}

/**
 * Tips from people who have been to the place. Each top-level tip is a card; its replies hang under it as
 * a tree, each level indented on a thread line. "Top": the most liked first, at every level, so the best
 * answer to the best tip is the first one read. "New": newest tips first, replies in the order they came.
 */
export function PlaceComments({ placeId, count }: { placeId: string; count?: number }) {
  const { t } = useTranslation()
  const [sort, setSort] = useState<CommentSort>('top')
  const { data, isPending, isError } = useComments(placeId, sort)
  const { data: me } = useMe()
  const canWrite = me?.verified ?? false
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null)
  const total = data?.total ?? count ?? 0
  const threads = useMemo(() => toTree(data?.items ?? [], sort), [data, sort])
  // Opened from a "someone replied" notification: bring the discussion into view once it is there.
  const { hash } = useLocation()
  const loaded = Boolean(data)
  useEffect(() => {
    if (loaded && hash === '#comments') document.getElementById('comments')?.scrollIntoView({ block: 'start' })
  }, [loaded, hash])

  return (
    <section id="comments" aria-labelledby="comments-title" className="scroll-mt-20 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="comments-title" className="font-display text-lg font-semibold">
          {t('comments.title')}
          {total > 0 && <span className="ms-2 text-base font-normal text-haze tabular-nums">{formatNumber(total)}</span>}
        </h2>
        {threads.length > 1 && (
          <div role="group" aria-label={t('comments.sort')} className="flex rounded-full border border-line bg-paper p-0.5 text-xs font-semibold">
            {(['top', 'new'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={sort === value}
                onClick={() => setSort(value)}
                className="min-h-8 rounded-full px-3 text-haze transition-colors aria-pressed:bg-dune aria-pressed:text-basalt"
              >
                {t(`comments.sortBy.${value}`)}
              </button>
            ))}
          </div>
        )}
      </div>

      {canWrite ? (
        <CommentForm placeId={placeId} placeholder={t('comments.placeholder')} submitLabel={t('comments.send')} />
      ) : me ? (
        <p className="rounded-lg bg-dune p-3 text-sm text-basalt/80">{t('comments.signInToWrite')}</p>
      ) : null}

      {isPending ? (
        <div aria-busy="true" className="space-y-2">
          {[0, 1].map((index) => <div key={index} className="h-24 animate-pulse rounded-lg bg-dune/60" />)}
        </div>
      ) : isError ? (
        <p className="text-sm text-danger">{t('comments.loadError')}</p>
      ) : threads.length === 0 ? (
        <p className="flex items-center gap-3 py-2 text-sm text-haze">
          <MessageSquare aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
          {t('comments.empty')}
        </p>
      ) : (
        <ol className="space-y-3">
          {threads.map((thread) => (
            <ThreadCard
              key={thread.comment.id}
              thread={thread}
              placeId={placeId}
              canWrite={canWrite}
              replyTo={replyTo?.rootId === thread.comment.id ? replyTo.comment : null}
              onReply={(comment) => setReplyTo(comment ? { comment, rootId: thread.comment.id } : null)}
            />
          ))}
        </ol>
      )}
    </section>
  )
}

/** Likes when the server counts them apart, else the score. */
const likes = (comment: PlaceComment) => comment.upvotes ?? comment.score

/** Builds the reply tree from the flat list and orders every level. */
function toTree(items: PlaceComment[], sort: CommentSort): Node[] {
  const nodes = new Map(items.map((comment) => [comment.id, { comment, children: [], size: 0 } as Node]))
  const roots: Node[] = []
  for (const node of nodes.values()) {
    const parent = node.comment.parentId ? nodes.get(node.comment.parentId) : undefined
    ;(parent ? parent.children : roots).push(node)
  }
  const top = (a: Node, b: Node) =>
    likes(b.comment) - likes(a.comment) || b.comment.score - a.comment.score || a.comment.createdAt.localeCompare(b.comment.createdAt)
  const oldest = (a: Node, b: Node) => a.comment.createdAt.localeCompare(b.comment.createdAt)
  const order = (level: Node[], newest: boolean): Node[] => {
    level.sort(sort === 'top' ? top : newest ? (a, b) => oldest(b, a) : oldest)
    for (const node of level) node.size = order(node.children, false).reduce((sum, child) => sum + 1 + child.size, 0)
    return level
  }
  return order(roots, true)
}

function ThreadCard({ thread, placeId, canWrite, replyTo, onReply }: {
  thread: Node
  placeId: string
  canWrite: boolean
  replyTo: PlaceComment | null
  onReply: (comment: PlaceComment | null) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(true)
  const showReplies = open || replyTo !== null

  return (
    <li className="rounded-lg border border-line bg-paper p-4">
      <CommentBody comment={thread.comment} placeId={placeId} canWrite={canWrite} onReply={() => onReply(thread.comment)} />
      {replyTo?.id === thread.comment.id && <ReplyForm placeId={placeId} target={replyTo} onDone={() => onReply(null)} />}

      {thread.size > 0 && (
        <>
          {showReplies && <Replies nodes={thread.children} placeId={placeId} canWrite={canWrite} replyTo={replyTo} onReply={onReply} />}
          <button
            type="button"
            aria-expanded={showReplies}
            onClick={() => setOpen(!showReplies)}
            className="-ms-2 mt-1 min-h-9 rounded-full px-2 text-xs font-semibold text-olive hover:bg-dune/60 dark:text-ink-1"
          >
            {showReplies ? t('comments.hideReplies') : t('comments.showReplies', { count: formatNumber(thread.size) })}
          </button>
        </>
      )}
    </li>
  )
}

/** One level of replies, indented on a thread line that starts under the parent's avatar. */
function Replies({ nodes, placeId, canWrite, replyTo, onReply }: {
  nodes: Node[]
  placeId: string
  canWrite: boolean
  replyTo: PlaceComment | null
  onReply: (comment: PlaceComment | null) => void
}) {
  return (
    <ol className="ms-3.5 mt-1 border-s-2 border-line ps-3">
      {nodes.map(({ comment, children }) => (
        <li key={comment.id} className="pt-3">
          <CommentBody comment={comment} placeId={placeId} canWrite={canWrite} onReply={() => onReply(comment)} small />
          {replyTo?.id === comment.id && <ReplyForm placeId={placeId} target={replyTo} onDone={() => onReply(null)} />}
          {children.length > 0 && <Replies nodes={children} placeId={placeId} canWrite={canWrite} replyTo={replyTo} onReply={onReply} />}
        </li>
      ))}
    </ol>
  )
}

/** The answer box, right under the comment being answered. */
function ReplyForm({ placeId, target, onDone }: { placeId: string; target: PlaceComment; onDone: () => void }) {
  const { t } = useTranslation()
  // A reply to a reply too deep for the backend goes to that reply's parent instead.
  const parentId = target.depth >= MAX_DEPTH ? target.parentId ?? target.id : target.id
  return (
    <div className="mt-2">
      <CommentForm
        placeId={placeId}
        parentId={parentId}
        placeholder={t('comments.replyPlaceholder', { name: target.author?.name ?? '' })}
        submitLabel={t('comments.reply')}
        onDone={onDone}
        autoFocus
      />
    </div>
  )
}

function CommentBody({ comment, placeId, canWrite, onReply, small = false }: {
  comment: PlaceComment
  placeId: string
  canWrite: boolean
  onReply: () => void
  small?: boolean
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const remove = useDeleteComment(placeId)
  const mine = comment.mine

  if (comment.removed) return <p className="text-sm text-haze italic">{t('comments.removed')}</p>

  const ghost = 'inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 transition-colors hover:bg-dune/60 hover:text-basalt'
  return (
    <article>
      <header className="flex items-center gap-2.5">
        <Avatar id={comment.author?.id} name={comment.author?.name} url={comment.author?.avatarUrl} className={small ? 'size-7 text-xs' : 'size-9 text-sm'} />
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
            <span dir="auto" className="min-w-0 truncate font-semibold text-basalt">{comment.author?.name}</span>
            {comment.author?.visited && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-olive/12 px-2 py-0.5 text-[11px] font-semibold text-olive dark:text-ink-1">
                <MapPinCheck aria-hidden="true" className="size-3" strokeWidth={2.25} />
                {t('comments.visited')}
              </span>
            )}
          </p>
          <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-haze">
            <time dateTime={comment.createdAt}>{formatRelativeTime(comment.createdAt)}</time>
            {comment.editedAt && <span>· {t('comments.edited')}</span>}
          </p>
        </div>
      </header>

      {editing ? (
        <div className="mt-2">
          <CommentForm
            placeId={placeId}
            editId={comment.id}
            initial={comment.body}
            submitLabel={t('comments.save')}
            onDone={() => setEditing(false)}
            autoFocus
          />
        </div>
      ) : (
        <p dir="auto" className="mt-2 text-[15px] leading-relaxed break-words whitespace-pre-line text-basalt">{comment.body}</p>
      )}

      {!editing && (
        <div className="-ms-2.5 mt-1.5 flex items-center gap-1 text-xs font-semibold text-haze">
          {confirmDelete ? (
            <>
              <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(comment.id)} className="min-h-9 rounded-full px-2.5 text-danger hover:bg-danger/10">
                {t('comments.confirmDelete')}
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className={ghost}>{t('common.cancel')}</button>
            </>
          ) : (
            <>
              <Votes comment={comment} placeId={placeId} disabled={!canWrite || (mine?.isAuthor ?? false)} />
              {canWrite && (
                <button type="button" onClick={onReply} className={ghost}>
                  <Reply aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={2} />
                  {t('comments.reply')}
                </button>
              )}
              {mine?.isAuthor ? (
                <span className="ms-auto flex items-center gap-1">
                  {mine.canEdit && (
                    <button type="button" onClick={() => setEditing(true)} className={ghost}>
                      <Pencil aria-hidden="true" className="size-3.5" strokeWidth={2} />
                      {t('comments.edit')}
                    </button>
                  )}
                  <button type="button" onClick={() => setConfirmDelete(true)} className={`${ghost} hover:text-danger`}>
                    <Trash2 aria-hidden="true" className="size-3.5" strokeWidth={2} />
                    {t('comments.delete')}
                  </button>
                </span>
              ) : canWrite ? (
                <span className="ms-auto">
                  <ReportButton target={{ type: 'comment', id: comment.id }} labelled />
                </span>
              ) : null}
            </>
          )}
        </div>
      )}
    </article>
  )
}

/**
 * Thumbs up and down, icons only, each with its own count. Pressing the same one again takes the vote back.
 * A server that sends only the score: the score sits by the thumb up, the thumb down has no number.
 */
function Votes({ comment, placeId, disabled }: { comment: PlaceComment; placeId: string; disabled: boolean }) {
  const { t } = useTranslation()
  const vote = useVoteComment(placeId)
  const current = comment.mine?.vote ?? 0
  const split = comment.upvotes !== undefined && comment.downvotes !== undefined
  const press = (value: -1 | 1) => {
    fx.press()
    vote.mutate({ id: comment.id, value: current === value ? 0 : value })
  }
  const button = 'inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-full px-2 tabular-nums transition-colors hover:bg-dune/60 hover:text-basalt disabled:pointer-events-none'
  return (
    <span className="inline-flex items-center">
      <button type="button" aria-label={t('comments.upvote')} aria-pressed={current === 1} disabled={disabled} onClick={() => press(1)} className={`${button} aria-pressed:text-signal-ink`}>
        <ThumbsUp aria-hidden="true" className="size-4" strokeWidth={2} fill={current === 1 ? 'currentColor' : 'none'} />
        {formatNumber(split ? comment.upvotes! : comment.score)}
      </button>
      <button type="button" aria-label={t('comments.downvote')} aria-pressed={current === -1} disabled={disabled} onClick={() => press(-1)} className={`${button} aria-pressed:text-basalt`}>
        <ThumbsDown aria-hidden="true" className="size-4" strokeWidth={2} fill={current === -1 ? 'currentColor' : 'none'} />
        {split && formatNumber(comment.downvotes!)}
      </button>
    </span>
  )
}

/** New comment, reply or edit: a text box that grows with the text, a counter near the limit. */
function CommentForm({ placeId, parentId, editId, initial = '', placeholder, submitLabel, onDone, autoFocus }: {
  placeId: string
  parentId?: string
  editId?: string
  initial?: string
  placeholder?: string
  submitLabel: string
  onDone?: () => void
  autoFocus?: boolean
}) {
  const { t } = useTranslation()
  const [body, setBody] = useState(initial)
  const add = useAddComment(placeId)
  const edit = useEditComment(placeId)
  const save = editId ? edit : add
  const box = useRef<HTMLTextAreaElement>(null)
  const noticeId = useId()
  const trimmed = body.trim()
  const left = MAX_LENGTH - body.length
  const unchanged = editId !== undefined && trimmed === initial.trim()
  // The server's answer wins; until there is one, a gentle heads-up about what the filter will refuse.
  const refused = save.error ? problemOf(save.error) : null
  const warning = refused ? null : likelyRejection(body)
  const canSend = Boolean(trimmed) && left >= 0 && !save.isPending && !unchanged

  useEffect(() => {
    const element = box.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, 320)}px`
  }, [body])

  function submit(event?: FormEvent) {
    event?.preventDefault()
    if (!canSend) return
    const done = () => {
      fx.sparkle()
      setBody('')
      onDone?.()
    }
    if (editId) edit.mutate({ id: editId, body: trimmed }, { onSuccess: done })
    else add.mutate({ body: trimmed, ...(parentId && { parentId }) }, { onSuccess: done })
  }

  return (
    <form
      onSubmit={submit}
      className={`rounded-lg border bg-paper transition-[border-color,box-shadow] duration-150 focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-olive)_14%,transparent)] ${
        refused || left < 0 ? 'border-danger/60' : 'border-line focus-within:border-olive'
      }`}
    >
      <textarea
        ref={box}
        dir="auto"
        rows={2}
        value={body}
        maxLength={MAX_LENGTH + 200}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={placeholder ?? submitLabel}
        aria-invalid={Boolean(refused) || left < 0}
        aria-describedby={refused || warning ? noticeId : undefined}
        onChange={(event) => {
          setBody(event.target.value)
          if (save.error) save.reset() // the text changed: the old refusal no longer applies
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit()
          if (event.key === 'Escape' && onDone) onDone()
        }}
        className="block w-full resize-none rounded-t-lg bg-transparent px-3.5 pt-3 pb-1 text-[15px] leading-relaxed text-basalt placeholder:text-haze focus:outline-none"
      />

      {(refused || warning) && (
        <div
          id={noticeId}
          role={refused ? 'alert' : 'status'}
          className={`mx-2 mb-1 flex gap-2.5 rounded-md px-3 py-2.5 text-sm leading-snug ${refused ? 'bg-danger/8 text-basalt' : 'bg-signal/10 text-basalt'}`}
        >
          {refused ? (
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-danger" strokeWidth={2} />
          ) : (
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-signal-ink" strokeWidth={2} />
          )}
          <p>
            {refused && isRejection(refused) && <span className="font-semibold">{t('comments.notPosted')} </span>}
            {refused ? problemText(save.error) : t(`social.problem.${warning}`)}
          </p>
        </div>
      )}

      <div className="flex items-center gap-2 px-2 pt-1 pb-2">
        {left < 100 && (
          <span aria-live="polite" className={`ps-1.5 text-xs font-medium tabular-nums ${left < 0 ? 'text-danger' : 'text-haze'}`}>
            {formatNumber(left)}
          </span>
        )}
        <div className="ms-auto flex items-center gap-1">
          {onDone && (
            <button type="button" onClick={onDone} className={`${buttonClass.ghost} min-h-10 px-3`}>{t('common.cancel')}</button>
          )}
          <button type="submit" disabled={!canSend} aria-busy={save.isPending} className={`${buttonClass.dark} min-h-10 gap-1.5 px-4`}>
            {save.isPending ? (
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin" strokeWidth={2} />
            ) : (
              <SendHorizontal aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={2} />
            )}
            {submitLabel}
          </button>
        </div>
      </div>
    </form>
  )
}

const isRejection = (problem: SocialProblem) => problem.startsWith('rejected')

/**
 * What the comment filter will most likely refuse, guessed while the text is typed so nobody writes a
 * long tip only to have it bounce: a link, contact details, or shouting in capitals. The server decides.
 */
function likelyRejection(text: string): CommentRejection | null {
  const email = /[^\s@]+@[^\s@]+\.[^\s@]+/u.test(text)
  const handle = /(?:^|\s)@\w{3,}/u.test(text)
  // A phone number: nine or more digits in one run (spaces, dashes, brackets allowed), not "2023 2024".
  const phone = (text.match(/\+?\d[\d\s().-]{7,}\d/gu) ?? []).some((run) => run.replace(/\D/g, '').length >= 9)
  if (email || handle || phone) return 'rejected_contact'
  if (/(https?:\/\/|www\.|\b[\p{L}\d-]+\.(com|net|org|ae|io|me|ly|app|co|info|biz)\b)/iu.test(text)) return 'rejected_link'
  const letters = text.match(/\p{L}/gu) ?? []
  const upper = text.match(/\p{Lu}/gu) ?? []
  const lower = text.match(/\p{Ll}/gu) ?? []
  // Only for scripts that have capitals (Arabic, Chinese… have none and never trip it).
  if (upper.length + lower.length >= 12 && upper.length / letters.length > 0.7) return 'rejected_caps'
  return null
}
