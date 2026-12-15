import type { FilmSound } from './sound'

export interface ChapterProps {
  /** Move on to the next chapter (the last one hands off to the app). */
  next: () => void
  sound: FilmSound
  /**
   * The wide cut: a landscape screen (a laptop, a desktop window, a phone or tablet on its side). Every chapter
   * has its own composition for it; it can flip while a chapter plays (the phone is turned), so a chapter never
   * remounts on it and re-lays itself out instead. CSS side: the `wide:` and `short:` variants.
   */
  wide: boolean
}
