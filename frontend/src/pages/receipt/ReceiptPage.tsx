import { ArrowLeft, Camera, ImageUp, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { useSubmitReceipt } from '../../api/hooks'
import { buttonClass } from '../../components/ui/button'
import { ReceiptResult } from './ReceiptResult'
import { ScanningPreview } from './ScanningPreview'

export function ReceiptPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const submit = useSubmitReceipt()
  const cameraInput = useRef<HTMLInputElement>(null)
  const galleryInput = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0]
    event.target.value = ''
    if (!picked) return
    submit.reset()
    setFile(picked)
  }

  function restart() {
    submit.reset()
    setFile(null)
    setPreviewUrl(null)
  }

  if (submit.isSuccess) {
    return <ReceiptResult submission={submit.data} onAnother={restart} />
  }

  return (
    <div className="space-y-6">
      <button type="button" onClick={() => navigate(-1)} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-olive">
        <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
        {t('common.back')}
      </button>

      <header className="space-y-2">
        <h1 className="font-display text-2xl font-bold text-balance">{t('receipt.title')}</h1>
        <p className="text-haze">{t('receipt.intro')}</p>
      </header>

      <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="sr-only" onChange={choose} tabIndex={-1} aria-hidden="true" />
      <input ref={galleryInput} type="file" accept="image/*" className="sr-only" onChange={choose} tabIndex={-1} aria-hidden="true" />

      {previewUrl ? (
        <ScanningPreview src={previewUrl} scanning={submit.isPending} />
      ) : (
        <button
          type="button"
          onClick={() => cameraInput.current?.click()}
          className="group grid aspect-[4/3] w-full place-items-center rounded-lg border-2 border-dashed border-dune-deep bg-dune/40 text-olive transition-colors hover:bg-dune/70"
        >
          <span className="flex flex-col items-center gap-3">
            <span className="grid size-16 place-items-center rounded-full bg-olive text-snow transition-transform group-active:scale-95">
              <Camera aria-hidden="true" className="size-7" strokeWidth={1.75} />
            </span>
            <span className="font-semibold">{t('receipt.takePhoto')}</span>
            <span className="max-w-60 text-center text-sm text-haze">{t('receipt.photoTip')}</span>
          </span>
        </button>
      )}

      {submit.isError && (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/5 p-3 text-sm text-danger">
          {t('receipt.error')}
        </p>
      )}

      {previewUrl ? (
        <div className="space-y-3">
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button type="button" onClick={restart} disabled={submit.isPending} className={buttonClass.secondary} aria-label={t('receipt.retake')}>
              <RotateCcw aria-hidden="true" className="size-4" strokeWidth={1.75} />
            </button>
            <button type="button" disabled={!file || submit.isPending} onClick={() => file && submit.mutate(file)} className={buttonClass.primary}>
              {submit.isPending ? t('receipt.reading') : t('receipt.submit')}
            </button>
          </div>
          <p className="text-center text-xs text-haze">{t('receipt.aiNote')}</p>
        </div>
      ) : (
        <div className="space-y-3">
          <button type="button" onClick={() => galleryInput.current?.click()} className={`${buttonClass.secondary} w-full`}>
            <ImageUp aria-hidden="true" className="size-4" strokeWidth={1.75} />
            {t('receipt.fromGallery')}
          </button>
          <Link to="/profile" className="block text-center text-sm text-haze underline-offset-4 hover:underline">
            {t('receipt.history')}
          </Link>
        </div>
      )}
    </div>
  )
}
