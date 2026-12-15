// The Privacy Policy and the Terms of Use (namespace "legal"). English only for now: every other language falls
// back to it. Imported by the legal screens alone, so the long texts stay out of the main bundle.
import i18n, { i18nReady } from './index'
import type { Language } from './languages'
import en from './legal/en.json'

export const LEGAL_NS = 'legal'

function register() {
  if (!i18n.hasResourceBundle('en', LEGAL_NS)) i18n.addResourceBundle('en', LEGAL_NS, en, true, true)
}

if (i18n.isInitialized) register()
else void i18nReady.then(register)

/** The language the legal texts are shown in: the app's own when they exist in it, English otherwise. */
export function legalLanguage(language: Language): Language {
  return i18n.hasResourceBundle(language, LEGAL_NS) ? language : 'en'
}
