import i18n from 'i18next'
import type { ResourceLanguage } from 'i18next'
import { initReactI18next } from 'react-i18next'
import { getDirection, languages, parseLanguage } from './languages'
import type { Language } from './languages'
import en from './locales/en.json'

export { getDirection, languageDefinitions, languages } from './languages'
export type { Language } from './languages'

const fallback = 'en'
const storageKey = 'lang'
const localeImports = import.meta.glob<ResourceLanguage>(
  ['./locales/*.json', '!./locales/en.json'],
  { import: 'default' },
)

export function getLanguage(): Language {
  return parseLanguage(i18n.language) ?? fallback
}

export function getContentLanguage(): 'en' | 'ar' {
  return getLanguage() === 'ar' ? 'ar' : 'en'
}

function detectLanguage(): Language {
  try {
    const saved = parseLanguage(localStorage.getItem(storageKey) ?? undefined)
    if (saved) return saved
  } catch {
    // A browser can block access to local storage.
  }
  if (typeof navigator !== 'undefined') {
    for (const preference of navigator.languages ?? [navigator.language]) {
      const language = parseLanguage(preference)
      if (language) return language
    }
  }
  return fallback
}

function updateDocumentLanguage() {
  if (typeof document === 'undefined') return
  const language = getLanguage()
  document.documentElement.lang = language
  document.documentElement.dir = getDirection(language)
  document.title = i18n.t('common.appName')
}

function loadLocale(language: Language) {
  const load = localeImports[`./locales/${language}.json`]
  if (!load) throw new Error(`Missing locale: ${language}`)
  return load()
}

async function initialize() {
  let language = detectLanguage()
  const resources: Record<string, ResourceLanguage> = { en: { translation: en } }

  if (language !== fallback) {
    try {
      resources[language] = { translation: await loadLocale(language) }
    } catch {
      // A first-time locale download can fail offline. Keep the stored preference for the next launch.
      language = fallback
    }
  }

  await i18n.use(initReactI18next).init({
    lng: language,
    resources,
    supportedLngs: languages,
    fallbackLng: fallback,
    load: 'languageOnly',
    initAsync: false,
    interpolation: { escapeValue: false },
  })
}

i18n.on('initialized', updateDocumentLanguage)
i18n.on('languageChanged', updateDocumentLanguage)

export const i18nReady = initialize()
let switchRequest = 0

export async function setLanguage(language: Language): Promise<void> {
  const request = ++switchRequest
  if (!i18n.hasResourceBundle(language, 'translation')) {
    try {
      const translation = await loadLocale(language)
      i18n.addResourceBundle(language, 'translation', translation)
    } catch (error) {
      if (request === switchRequest) throw error
      return
    }
  }
  if (request !== switchRequest) return
  await i18n.changeLanguage(language)
  if (request !== switchRequest) return
  try {
    localStorage.setItem(storageKey, language)
  } catch {
    // The selected language still applies for this session.
  }
}

export default i18n
