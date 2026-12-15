import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { languageDefinitions, languages } from '../i18n'
import { getDirection, parseLanguage } from '../i18n/languages'
import { useLanguage } from '../i18n/useLanguage'

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation()
  const { lang, setLang } = useLanguage()
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)

  return (
    <div className={compact ? 'w-36 max-w-[45%] shrink-0' : 'w-full'}>
      <select
        aria-label={t('common.language')}
        aria-busy={loading || undefined}
        className="min-h-11 w-full rounded-lg border border-line bg-paper px-3 py-2 text-base font-semibold text-basalt"
        value={lang}
        disabled={loading}
        onChange={async (event) => {
          const next = parseLanguage(event.currentTarget.value)
          if (!next || next === lang) return
          setLoading(true)
          setFailed(false)
          try {
            await setLang(next)
          } catch {
            setFailed(true)
          } finally {
            setLoading(false)
          }
        }}
      >
        {languages.map((language) => (
          <option key={language} value={language} lang={language} dir={getDirection(language)}>
            {languageDefinitions[language].nativeName}
          </option>
        ))}
      </select>
      {failed && <p role="alert" className="mt-1 text-xs text-danger">{t('common.unexpectedError')}</p>}
    </div>
  )
}
