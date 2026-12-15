import { readdirSync, readFileSync } from 'node:fs'

const directory = new URL('../src/i18n/locales/', import.meta.url)
const definitions = readJson(new URL('../src/i18n/languages.json', import.meta.url))
const codes = Object.keys(definitions)
const errors = []

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function flatten(value, prefix = '', strings = new Map()) {
  for (const [key, child] of Object.entries(value)) {
    const path = prefix + key
    if (child !== null && typeof child === 'object' && !Array.isArray(child) && Object.keys(child).length) {
      flatten(child, path + '.', strings)
    } else {
      strings.set(path, child)
    }
  }
  return strings
}

function placeholders(value) {
  return [...new Set(Array.from(value.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g), ([, name]) => name))]
    .sort().join(', ')
}

const source = flatten(readJson(new URL('en.json', directory)))
const expectedFiles = new Set(codes.map((code) => code + '.json'))
for (const file of readdirSync(directory)) {
  if (file.endsWith('.json') && !expectedFiles.has(file)) errors.push(`Unregistered locale: ${file}`)
}

for (const group of ['languages', 'languageShort', 'languageNative']) {
  const prefix = `common.${group}.`
  for (const code of codes) {
    if (!source.has(prefix + code)) errors.push(`en: missing ${prefix + code}`)
  }
  for (const key of source.keys()) {
    if (key.startsWith(prefix) && !codes.includes(key.slice(prefix.length))) errors.push(`en: unknown language ${key}`)
  }
}

const pluralFamilies = [...source.keys()]
  .filter((key) => key.endsWith('_one') && source.has(key.slice(0, -4) + '_other'))
  .map((key) => key.slice(0, -4))
const singulars = [...source].filter(([key]) => !pluralFamilies.some((family) => key.startsWith(family + '_')))

for (const code of codes) {
  const { locale, nativeName, pluralFallback } = definitions[code]
  const pluralLocale = Intl.PluralRules.supportedLocalesOf(code).length ? code : pluralFallback ?? code
  if (!Intl.PluralRules.supportedLocalesOf(pluralLocale).length || !Intl.NumberFormat.supportedLocalesOf(locale).length) {
    errors.push(`${code}: unsupported Intl locale ${locale}`)
  }
  const plurals = new Intl.PluralRules(pluralLocale).resolvedOptions().pluralCategories
  const expected = new Map(singulars)
  for (const family of pluralFamilies) {
    for (const category of plurals) {
      const key = `${family}_${category}`
      expected.set(key, source.get(key) ?? source.get(family + '_other'))
    }
  }

  let strings
  try {
    strings = flatten(readJson(new URL(code + '.json', directory)))
  } catch (error) {
    errors.push(`${code}: ${error.message}`)
    continue
  }

  if (strings.get(`common.languageNative.${code}`) !== nativeName) {
    errors.push(`${code}: native name differs from the language registry`)
  }
  for (const [key, reference] of expected) {
    const value = strings.get(key)
    if (typeof value !== 'string' || !value.trim()) {
      errors.push(`${code}: missing or empty string ${key}`)
    } else if (typeof reference === 'string' && placeholders(value) !== placeholders(reference)) {
      errors.push(`${code}: ${key} placeholders [${placeholders(value)}], expected [${placeholders(reference)}]`)
    }
  }
  for (const key of strings.keys()) {
    if (!expected.has(key)) errors.push(`${code}: unexpected key ${key}`)
  }
}

if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
} else {
  console.log(`Checked ${codes.length} locales for keys, CLDR plural forms and interpolation placeholders.`)
}
