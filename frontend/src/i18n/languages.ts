import definitions from './languages.json'

export type Language = keyof typeof definitions
type Direction = 'rtl' | 'ltr'

interface LanguageDefinition {
  nativeName: string
  direction: string
  locale: string
  aliases?: string[]
  mapAliases?: string[]
  localMapFallback?: boolean
  pluralFallback?: string
}

export const languageDefinitions: Record<Language, LanguageDefinition> = definitions
export const languages = Object.keys(definitions) as Language[]

const codes = new Map(languages.flatMap((language) =>
  [language, ...(languageDefinitions[language].aliases ?? [])].map((code) => [code.toLowerCase(), language] as const),
))

export function parseLanguage(value?: string): Language | undefined {
  const parts = value?.trim().toLowerCase().split(/[-_]/)
  if (!parts?.[0]) return undefined
  while (parts.length) {
    const language = codes.get(parts.join('-'))
    if (language) return language
    parts.pop()
  }
  return undefined
}

export function getDirection(language: Language): Direction {
  return languageDefinitions[language].direction === 'rtl' ? 'rtl' : 'ltr'
}

export function mapNameFields(language: Language): string[] {
  const { mapAliases = [], localMapFallback } = languageDefinitions[language]
  const local = [language, ...mapAliases].flatMap((code) => [`name:${code}`, `name_${code}`])
  if (localMapFallback) return [...local, 'name']
  return [...new Set([...local, 'name:en', 'name_en', 'name:latin', 'name_int', 'name'])]
}
