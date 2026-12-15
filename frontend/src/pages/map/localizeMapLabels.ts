import type { ExpressionSpecification, Map as MapLibreMap } from 'maplibre-gl'
import { mapNameFields } from '../../i18n/languages'
import type { Language } from '../../i18n/languages'

const nameProperty = /^name(?:[:_].+)?$/

function usesName(value: unknown): boolean {
  if (typeof value === 'string') return /\{name(?:[:_][^}]+)?\}/.test(value)
  if (!Array.isArray(value)) return false

  return (
    ((value[0] === 'get' || value[0] === 'has') && typeof value[1] === 'string' && nameProperty.test(value[1]))
    || value.some(usesName)
  )
}

export function localizeMapLabels(map: MapLibreMap, lang: Language) {
  const localized: ExpressionSpecification = ['coalesce', ...mapNameFields(lang).map((key): ExpressionSpecification => ['get', key])]
  const serialized = JSON.stringify(localized)

  for (const layer of map.getStyle()?.layers ?? []) {
    if (layer.type !== 'symbol') continue

    const field = layer.layout?.['text-field']
    if (usesName(field) && JSON.stringify(field) !== serialized) {
      map.setLayoutProperty(layer.id, 'text-field', localized)
    }
  }
}
