// The business cabinet's own texts (namespace "business"): English, Arabic and Russian only, as agreed with the
// backend (the cabinet is for business owners and cashiers). Other languages fall back to English.
import i18n, { i18nReady } from './index'
import ar from './business/ar.json'
import en from './business/en.json'
import ru from './business/ru.json'

export const BUSINESS_NS = 'business'

// Runs before the app's first render: this module is imported by screens in the main bundle.
export const businessI18nReady = i18nReady.then(() => {
  for (const [language, texts] of Object.entries({ en, ar, ru })) i18n.addResourceBundle(language, BUSINESS_NS, texts, true, true)
})
