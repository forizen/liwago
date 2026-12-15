import { useTranslation } from 'react-i18next'
import { getDirection, getLanguage, setLanguage } from './index'

export function useLanguage() {
  useTranslation()
  const lang = getLanguage()

  return {
    lang,
    setLang: setLanguage,
    dir: getDirection(lang),
  }
}
