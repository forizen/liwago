import { Check, ImageUp, LogOut } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useMe } from '../../api/hooks'
import { useBusinessContent, useLeaveBusiness, useSubmitDescription, useSubmitPhoto, useUpdateContacts, useWithdrawSubmission } from '../../api/businessHooks'
import { businessApi } from '../../api'
import { buttonClass } from '../../components/ui/button'
import { formatDate } from '../../i18n/format'
import { fx } from '../../lib/haptics'
import { partnerColors } from '../../lib/partnerColors'
import type { BusinessProfile, ContentSubmission, OpeningHours, PartnerColor, Weekday } from '../../types'
import { ErrorText, Field, Panel, Skeleton } from './ui'
import { inputClass, useBusinessT, useCabinet } from './cabinet'

const weekdays: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const empty = (value: string) => value.trim() || null
const colors = Object.keys(partnerColors) as PartnerColor[]

/**
 * The business as guests see it. The owner edits contacts and hours here and sends a new photo or description
 * for review; the name, TRN and receipt names change only through the LiwaGo team.
 */
export function Details() {
  const { business } = useCabinet()
  const owner = business.role === 'owner'
  return (
    <div className="space-y-4">
      <Contacts business={business} editable={owner} />
      {owner && <Content />}
      <Fixed business={business} />
      {!owner && <Leave />}
    </div>
  )
}

function Contacts({ business, editable }: { business: BusinessProfile; editable: boolean }) {
  const t = useBusinessT()
  const [phone, setPhone] = useState(business.phone ?? '')
  const [whatsapp, setWhatsapp] = useState(business.whatsapp ?? '')
  const [hours, setHours] = useState<OpeningHours>(business.openingHours)
  const [labelColor, setLabelColor] = useState<PartnerColor | undefined>(business.labelColor)
  const update = useUpdateContacts(business.id)

  const cleanHours = Object.fromEntries(Object.entries(hours).filter(([, value]) => value?.trim())) as OpeningHours
  const changed =
    (empty(phone) ?? undefined) !== business.phone ||
    (empty(whatsapp) ?? undefined) !== business.whatsapp ||
    JSON.stringify(cleanHours) !== JSON.stringify(business.openingHours) ||
    labelColor !== business.labelColor

  return (
    <Panel title={t('details.contactsTitle')}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          update.mutate(
            { phone: empty(phone), whatsapp: empty(whatsapp), openingHours: Object.keys(cleanHours).length ? cleanHours : null, labelColor: labelColor ?? null },
            { onSuccess: () => fx.sparkle() },
          )
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('details.phone')}>
            <input type="tel" dir="ltr" inputMode="tel" value={phone} disabled={!editable} onChange={(e) => setPhone(e.target.value)} placeholder="+971 50 000 0000" className={inputClass} />
          </Field>
          <Field label={t('details.whatsapp')}>
            <input type="tel" dir="ltr" inputMode="tel" value={whatsapp} disabled={!editable} onChange={(e) => setWhatsapp(e.target.value)} placeholder="+971 50 000 0000" className={inputClass} />
          </Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t('details.hours')}</legend>
          <p className="text-xs text-haze">{t('details.hoursHint')}</p>
          <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            {weekdays.map((day) => (
              <label key={day} className="flex items-center gap-3">
                <span className="w-24 shrink-0 text-sm">{t(`weekday.${day}`)}</span>
                <input
                  value={hours[day] ?? ''}
                  disabled={!editable}
                  maxLength={40}
                  onChange={(e) => setHours({ ...hours, [day]: e.target.value })}
                  placeholder={t('details.closed')}
                  className={inputClass}
                />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t('details.labelColor')}</legend>
          <p className="text-xs text-haze">{t('details.labelColorHint')}</p>
          <div role="radiogroup" aria-label={t('details.labelColor')} className="flex flex-wrap gap-2">
            <button
              type="button"
              role="radio"
              aria-checked={labelColor === undefined}
              disabled={!editable}
              onClick={() => setLabelColor(undefined)}
              className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${labelColor === undefined ? 'border-night bg-night text-snow' : 'border-line bg-paper'}`}
            >
              {t('details.labelColorDefault')}
            </button>
            {colors.map((color) => (
              <button
                key={color}
                type="button"
                role="radio"
                aria-checked={labelColor === color}
                aria-label={t(`details.color.${color}`)}
                disabled={!editable}
                onClick={() => setLabelColor(color)}
                className={`grid size-11 place-items-center rounded-full ${partnerColors[color].ring} ${labelColor === color ? 'ring-2 ring-night ring-offset-2' : ''}`}
              >
                {labelColor === color && <Check aria-hidden="true" className="size-5 text-snow" strokeWidth={2.5} />}
              </button>
            ))}
          </div>
        </fieldset>
        {editable && (
          <>
            <ErrorText error={update.error} />
            {update.isSuccess && !changed && <p className="text-sm text-olive dark:text-ink-1">{t('details.saved')}</p>}
            <button type="submit" disabled={!changed || update.isPending} className={`${buttonClass.primary} w-full`}>
              {t('details.save')}
            </button>
          </>
        )}
      </form>
    </Panel>
  )
}

function Content() {
  const t = useBusinessT()
  const { business } = useCabinet()
  const content = useBusinessContent(business.id)
  const description = useSubmitDescription(business.id)
  const photo = useSubmitPhoto(business.id)
  const [en, setEn] = useState('')
  const [ar, setAr] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  if (content.isPending) return <Skeleton className="h-48" />
  if (content.isError) return <ErrorText error={content.error} />
  const { current, items } = content.data

  return (
    <Panel title={t('details.contentTitle')}>
      <p className="mb-4 text-sm text-basalt/80">{t('details.contentBody')}</p>

      <div className="space-y-4">
        <div className="space-y-2">
          <p className="text-sm font-semibold">{t('details.photo')}</p>
          {current.coverImageUrl ? (
            <img src={current.coverImageUrl} alt="" className="aspect-[16/9] w-full rounded-md object-cover" />
          ) : (
            <p className="rounded-md bg-chalk p-3 text-sm text-haze">{t('details.noPhoto')}</p>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) photo.mutate(file, { onSuccess: () => fx.sparkle() })
            }}
          />
          <button type="button" disabled={photo.isPending} onClick={() => fileInput.current?.click()} className={`${buttonClass.secondary} w-full`}>
            <ImageUp aria-hidden="true" className="size-4" strokeWidth={1.75} />
            {t('details.sendPhoto')}
          </button>
          <ErrorText error={photo.error} />
        </div>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            description.mutate({ en: en.trim() || undefined, ar: ar.trim() || undefined }, {
              onSuccess: () => {
                setEn('')
                setAr('')
                fx.sparkle()
              },
            })
          }}
        >
          <p className="text-sm font-semibold">{t('details.description')}</p>
          {(current.descriptionEn || current.descriptionAr) && (
            <div className="space-y-1 rounded-md bg-chalk p-3 text-sm text-basalt/80">
              {current.descriptionEn && <p dir="ltr">{current.descriptionEn}</p>}
              {current.descriptionAr && <p dir="rtl">{current.descriptionAr}</p>}
            </div>
          )}
          <Field label={t('details.descriptionEn')}>
            <textarea dir="ltr" lang="en" rows={3} maxLength={1000} value={en} onChange={(e) => setEn(e.target.value)} className={`${inputClass} py-2`} />
          </Field>
          <Field label={t('details.descriptionAr')}>
            <textarea dir="rtl" lang="ar" rows={3} maxLength={1000} value={ar} onChange={(e) => setAr(e.target.value)} className={`${inputClass} py-2`} />
          </Field>
          <ErrorText error={description.error} />
          <button type="submit" disabled={(!en.trim() && !ar.trim()) || description.isPending} className={`${buttonClass.dark} w-full`}>
            {t('details.sendDescription')}
          </button>
        </form>

        {items.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-semibold">{t('details.submissions')}</p>
            <ul className="divide-y divide-line rounded-md border border-line">
              {items.map((item) => <Submission key={item.id} item={item} />)}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  )
}

const statusTone: Record<ContentSubmission['status'], string> = {
  pending: 'bg-dune text-basalt',
  approved: 'bg-olive text-snow',
  rejected: 'bg-danger/10 text-danger',
  withdrawn: 'bg-chalk text-haze',
}

function Submission({ item }: { item: ContentSubmission }) {
  const t = useBusinessT()
  const { business } = useCabinet()
  const withdraw = useWithdrawSubmission(business.id)
  const preview = useSubmissionImage(business.id, item)

  return (
    <li className="flex gap-3 p-3">
      {item.kind === 'photo' && (preview ? <img src={preview} alt="" className="size-14 shrink-0 rounded-md object-cover" /> : <span className="size-14 shrink-0 rounded-md bg-dune" />)}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{t(`details.kind.${item.kind}`)}</span>
          <span className={`rounded-sm px-1.5 py-0.5 text-xs font-semibold ${statusTone[item.status]}`}>{t(`details.status.${item.status}`)}</span>
        </div>
        {item.descriptionEn && <p dir="ltr" className="line-clamp-2 text-sm text-basalt/80">{item.descriptionEn}</p>}
        {item.descriptionAr && <p dir="rtl" className="line-clamp-2 text-sm text-basalt/80">{item.descriptionAr}</p>}
        {item.rejectReason && <p dir="auto" className="text-sm text-danger">{item.rejectReason}</p>}
        <p className="text-xs text-haze">{formatDate(item.createdAt)}</p>
        {item.status === 'pending' && (
          <button type="button" disabled={withdraw.isPending} onClick={() => withdraw.mutate(item.id)} className="text-sm font-semibold text-olive underline-offset-4 hover:underline dark:text-ink-1">
            {t('details.withdraw')}
          </button>
        )}
      </div>
    </li>
  )
}

/** A photo under review sits behind auth: fetched with the token, shown as an object URL. */
function useSubmissionImage(businessId: string, item: ContentSubmission) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (item.kind !== 'photo' || !item.hasImage || item.status !== 'pending') return
    let objectUrl: string | undefined
    let alive = true
    businessApi.getSubmissionImage(businessId, item.id).then(
      (value) => {
        objectUrl = value
        if (alive && value) setUrl(value)
      },
      () => undefined,
    )
    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [businessId, item.id, item.kind, item.hasImage, item.status])
  return url
}

function Fixed({ business }: { business: BusinessProfile }) {
  const t = useBusinessT()
  return (
    <Panel title={t('details.fixedTitle')}>
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-haze">{t('details.name')}</dt>
          <dd dir="auto" className="text-end font-semibold">{business.name}</dd>
        </div>
        {business.trn && (
          <div className="flex justify-between gap-4">
            <dt className="text-haze">{t('details.trn')}</dt>
            <dd dir="ltr" className="font-mono">{business.trn}</dd>
          </div>
        )}
        {business.receiptNames.length > 0 && (
          <div className="flex justify-between gap-4">
            <dt className="shrink-0 text-haze">{t('details.receiptNames')}</dt>
            <dd dir="auto" className="text-end">{business.receiptNames.join(', ')}</dd>
          </div>
        )}
      </dl>
      <p className="mt-3 text-xs text-haze">{t('details.fixedNote')}</p>
    </Panel>
  )
}

function Leave() {
  const t = useBusinessT()
  const { business } = useCabinet()
  const me = useMe()
  const leave = useLeaveBusiness(business.id)
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)

  return (
    <div className="space-y-2">
      {confirming ? (
        <div className="space-y-2 rounded-lg bg-danger/5 p-3">
          <p className="text-sm">{t('details.leaveConfirm', { name: business.name })}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setConfirming(false)} className={buttonClass.secondary}>{t('cancel')}</button>
            <button
              type="button"
              disabled={!me.data || leave.isPending}
              onClick={() => me.data && leave.mutate(me.data.id, { onSuccess: () => navigate('/profile', { replace: true }) })}
              className={`${buttonClass.secondary} text-danger`}
            >
              {t('details.leave')}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={`${buttonClass.ghost} w-full text-danger`}>
          <LogOut aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
          {t('details.leave')}
        </button>
      )}
      <ErrorText error={leave.error} />
    </div>
  )
}
