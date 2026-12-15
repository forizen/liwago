import { useMutation } from '@tanstack/react-query'
import { CircleCheck, Ellipsis, Flag } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../api'
import { fx } from '../lib/haptics'
import type { ReportReason } from '../types'
import { Sheet } from './ui/Sheet'
import { buttonClass } from './ui/button'

type Target = { type: 'route' | 'place' | 'comment'; id: string }

const reasons: ReportReason[] = ['wrong_location', 'closed', 'unsafe', 'inappropriate', 'spam', 'other']
// A comment can be rude or spam, not closed or in the wrong place.
const commentReasons: ReportReason[] = ['inappropriate', 'spam', 'unsafe', 'other']

/**
 * The "⋯" of a place, route or comment: report a problem to the team (one report per item per person).
 * labelled: a small flag with "Report", for a row of text actions (under a comment).
 */
export function ReportButton({ target, labelled = false }: { target: Target; labelled?: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  return (
    <>
      {labelled ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 transition-colors hover:bg-dune/60 hover:text-basalt"
        >
          <Flag aria-hidden="true" className="size-3.5" strokeWidth={2} />
          {t('report.action')}
        </button>
      ) : (
        <button
          type="button"
          aria-label={t('report.more')}
          onClick={() => setOpen(true)}
          className="grid size-11 shrink-0 place-items-center rounded-full text-basalt transition-[background-color,transform] duration-150 ease-out hover:bg-dune/60 active:scale-[0.94]"
        >
          <Ellipsis aria-hidden="true" className="size-5" strokeWidth={1.75} />
        </button>
      )}
      {open && <ReportSheet target={target} onClose={() => setOpen(false)} />}
    </>
  )
}

function ReportSheet({ target, onClose }: { target: Target; onClose: () => void }) {
  const { t } = useTranslation()
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [comment, setComment] = useState('')
  const commentId = useId()
  const send = useMutation({
    mutationFn: () => api.reportContent(target, reason!, comment.trim() || undefined),
    onSuccess: (result) => (result.ok ? fx.sparkle() : fx.land(0.4)),
  })
  const result = send.data

  return (
    <Sheet title={t(`report.title.${target.type}`)} onClose={onClose}>
      {result?.ok ? (
        <div className="space-y-4 pb-2">
          <p className="flex items-start gap-3 rounded-lg bg-dune p-4 text-sm">
            <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-olive dark:text-ink-1" strokeWidth={1.75} />
            {t('report.thanks')}
          </p>
          <button type="button" onClick={onClose} className={`${buttonClass.secondary} w-full`}>{t('common.close')}</button>
        </div>
      ) : (
        <form
          className="space-y-4 pb-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (reason) send.mutate()
          }}
        >
          <fieldset className="space-y-1">
            <legend className="mb-2 text-sm text-basalt/80">{t('report.question')}</legend>
            {(target.type === 'comment' ? commentReasons : reasons).map((value) => (
              <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-chalk">
                <input
                  type="radio"
                  name="report-reason"
                  value={value}
                  checked={reason === value}
                  onChange={() => {
                    fx.tick()
                    setReason(value)
                  }}
                  className="size-5 shrink-0 accent-olive"
                />
                <span className="text-sm font-semibold">{t(`report.reason.${value}`)}</span>
              </label>
            ))}
          </fieldset>
          <div className="space-y-1">
            <label htmlFor={commentId} className="text-sm font-semibold">{t('report.comment')}</label>
            <textarea
              id={commentId}
              value={comment}
              maxLength={500}
              rows={3}
              onChange={(event) => setComment(event.target.value)}
              className="w-full rounded-md border border-line bg-chalk px-3 py-2 text-basalt outline-none focus-visible:border-olive focus-visible:ring-2 focus-visible:ring-olive/20"
            />
          </div>
          {result && !result.ok && (
            <p role="alert" className="text-sm text-danger">
              {t(`report.error.${result.code}`, { defaultValue: t('report.error.other') })}
            </p>
          )}
          {send.isError && <p role="alert" className="text-sm text-danger">{t('report.error.other')}</p>}
          <button type="submit" disabled={!reason || send.isPending} className={`${buttonClass.dark} w-full`}>
            <Flag aria-hidden="true" className="size-4" strokeWidth={1.75} />
            {t('report.send')}
          </button>
        </form>
      )}
    </Sheet>
  )
}
