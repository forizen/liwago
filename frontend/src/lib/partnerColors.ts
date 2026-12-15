import type { PartnerColor } from '../types'

/**
 * The palette partners pick their map label colour from. Bright, unusual colours that do not clash with
 * the category pins (olive, night, secret purple, camp blue) or the signal orange, and read on both the
 * light and the dark map. Text colour is chosen per swatch for contrast.
 */
export const partnerColors: Record<PartnerColor, { label: string; ring: string; tail: string }> = {
  saffron: { label: 'bg-[#e3a51c] text-night', ring: 'bg-[#e3a51c]', tail: 'border-t-[#e3a51c]' },
  lagoon: { label: 'bg-[#0c8f9b] text-snow', ring: 'bg-[#0c8f9b]', tail: 'border-t-[#0c8f9b]' },
  rose: { label: 'bg-[#cf3f68] text-snow', ring: 'bg-[#cf3f68]', tail: 'border-t-[#cf3f68]' },
  indigo: { label: 'bg-[#4a58cf] text-snow', ring: 'bg-[#4a58cf]', tail: 'border-t-[#4a58cf]' },
  emerald: { label: 'bg-[#16935b] text-snow', ring: 'bg-[#16935b]', tail: 'border-t-[#16935b]' },
}
